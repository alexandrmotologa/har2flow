import type { HarPipelineResult, NormalizedEntry, TokenObservation } from '@har2flow/har-core';
import { evaluateDependencyExpressions } from './expression-eval.js';
import type {
  DependencyEdge,
  DependencyGraph,
  DependencyTokenKind,
  GraphOverrides,
} from './types.js';
import { clusterEndpoints, filter401RetryDuplicates } from './url-clusterer.js';

const TRIVIAL_LITERALS = new Set([
  'true',
  'false',
  'null',
  'undefined',
  'none',
  'empty',
  'success',
  'error',
  'failed',
  'pending',
  'active',
  'bearer',
  'application/json',
  'text/html',
  'utf-8',
  'en-us',
  'gzip',
  'deflate',
  'keep-alive',
]);

function isCandidateToken(obs: TokenObservation, minLength: number, minEntropy: number): boolean {
  if (obs.isSecret) return obs.length >= 4;
  if (obs.length < minLength) return false;
  if (obs.safeLiteral && TRIVIAL_LITERALS.has(obs.safeLiteral.toLowerCase())) {
    return false;
  }
  if (obs.tokenHint === 'entity_id' || obs.tokenHint === 'cursor') {
    return obs.length >= 3;
  }
  return obs.entropy >= minEntropy;
}

function inferTokenKind(producer: TokenObservation, consumer: TokenObservation): DependencyTokenKind {
  const hint = producer.tokenHint ?? consumer.tokenHint;
  if (hint === 'jwt') return 'jwt';
  if (hint === 'session_cookie') return 'session_cookie';
  if (hint === 'csrf') return 'csrf';
  if (hint === 'oauth_token') return 'oauth_token';
  if (hint === 'cursor') return 'cursor';
  if (hint === 'api_key') return 'api_key';
  if (hint === 'entity_id') return 'entity_id';
  if (producer.location === 'set_cookie' || consumer.location === 'request_cookie') {
    return 'session_cookie';
  }
  if (producer.location === 'html_meta' || producer.location === 'html_input') {
    return 'csrf';
  }
  return 'other';
}

function scoreProducerMatch(
  producer: TokenObservation,
  consumer: TokenObservation,
  distance: number,
): number {
  let score = 0.72;
  if (producer.isSecret && consumer.isSecret) score += 0.1;
  if (producer.location === 'set_cookie' && consumer.location === 'request_cookie') score += 0.15;
  if (
    (producer.location === 'html_meta' || producer.location === 'html_input') &&
    consumer.keyName.toLowerCase().includes('csrf')
  ) {
    score += 0.15;
  }
  if (producer.keyName.toLowerCase() === consumer.keyName.toLowerCase()) score += 0.08;
  if (producer.tokenHint && producer.tokenHint === consumer.tokenHint) score += 0.06;
  score -= Math.min(0.12, distance * 0.015);
  return Number(Math.max(0.5, Math.min(0.99, score)).toFixed(2));
}

function safeIdentifier(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_]/g, '_').replace(/^_+|_+$/g, '') || 'token';
}

function buildN8nExpression(
  sourceStepName: string,
  producer: TokenObservation,
): { extractedVarName: string; n8nExpression: string } {
  const extractNodeName = `${sourceStepName}_Extract`;

  if (producer.location === 'response_json') {
    const cleanJsonPath = producer.path.startsWith('$.')
      ? `.${producer.path.slice(2)}`
      : producer.path === '$'
        ? ''
        : `.${producer.path}`;
    const varName = safeIdentifier(producer.keyName);
    return {
      extractedVarName: varName,
      n8nExpression: `={{ $('${sourceStepName}').item.json${cleanJsonPath} }}`,
    };
  }

  if (producer.location === 'set_cookie') {
    const varName = `cookie_${safeIdentifier(producer.keyName)}`;
    return {
      extractedVarName: varName,
      n8nExpression: `={{ $('${extractNodeName}').item.json.${varName} }}`,
    };
  }

  if (producer.location === 'html_meta' || producer.location === 'html_input') {
    const varName = `csrf_${safeIdentifier(producer.keyName)}`;
    return {
      extractedVarName: varName,
      n8nExpression: `={{ $('${extractNodeName}').item.json.${varName} }}`,
    };
  }

  // response_header
  const varName = `header_${safeIdentifier(producer.keyName.toLowerCase())}`;
  return {
    extractedVarName: varName,
    n8nExpression: `={{ $('${extractNodeName}').item.json.${varName} }}`,
  };
}

function formatTargetBindingLabel(consumer: TokenObservation): string {
  switch (consumer.location) {
    case 'request_header':
      return `Header: ${consumer.keyName}`;
    case 'request_cookie':
      return `Cookie: ${consumer.keyName}`;
    case 'request_path':
      return `Path: ${consumer.path}`;
    case 'request_query':
      return `Query: ?${consumer.keyName}=`;
    case 'request_body':
      return `Body: ${consumer.path}`;
    default:
      return consumer.path;
  }
}

export function computeMinimalChainClusterIds(
  clusters: { id: string; role: string }[],
  edges: DependencyEdge[],
  targetClusterId: string,
): string[] {
  const keep = new Set<string>([targetClusterId]);
  const queue = [targetClusterId];

  while (queue.length > 0) {
    const curr = queue.shift()!;
    for (const edge of edges) {
      if (edge.targetClusterId === curr && !keep.has(edge.sourceClusterId)) {
        keep.add(edge.sourceClusterId);
        queue.push(edge.sourceClusterId);
      }
    }
  }

  // Always preserve chronological cluster ordering
  return clusters.filter((c) => keep.has(c.id)).map((c) => c.id);
}

export function solveDependencyGraph(
  pipeline: HarPipelineResult,
  overrides: GraphOverrides = {},
): DependencyGraph {
  const { config } = pipeline;
  const { filtered: entries, hasAutoRefreshFlow, skipped401Count } = filter401RetryDuplicates(
    pipeline.entries,
  );

  // Pass 1: detect which request_path observations match an earlier produced token
  // so URL clustering treats single-occurrence linked IDs as parameterized path params.
  const linkedPathSegments = new Map<string, Set<number>>();
  const producedFingerprints = new Set<string>();

  for (const entry of entries) {
    for (const obs of entry.consumedTokens) {
      if (obs.location === 'request_path' && producedFingerprints.has(obs.fingerprint)) {
        const idxMatch = obs.path.match(/^path\[(\d+)\]$/);
        if (idxMatch?.[1]) {
          const set = linkedPathSegments.get(entry.id) ?? new Set<number>();
          set.add(Number.parseInt(idxMatch[1], 10));
          linkedPathSegments.set(entry.id, set);
        }
      }
    }
    for (const prod of entry.producedTokens) {
      if (isCandidateToken(prod, config.minTokenLength, config.minEntropyBits)) {
        producedFingerprints.add(prod.fingerprint);
      }
    }
  }

  const allClusters = clusterEndpoints(entries, linkedPathSegments, overrides);
  const entryToClusterId: Record<string, string> = {};
  const entryStepNames: Record<string, string> = {};
  for (const cluster of allClusters) {
    for (const entryId of cluster.entryIds) {
      entryToClusterId[entryId] = cluster.id;
      entryStepNames[entryId] = cluster.stepName;
    }
  }

  const edges: DependencyEdge[] = [];
  const seenEdgeKeys = new Set<string>();
  const paginationEdgeIds: string[] = [];

  // Pass 2: match every consumer token to closest preceding producer with best affinity
  for (let j = 0; j < entries.length; j += 1) {
    const targetEntry = entries[j]!;
    const targetClusterId = entryToClusterId[targetEntry.id]!;
    const targetStepName = entryStepNames[targetEntry.id]!;

    for (const consumer of targetEntry.consumedTokens) {
      if (!isCandidateToken(consumer, config.minTokenLength, config.minEntropyBits)) {
        continue;
      }

      let bestMatch: {
        sourceEntry: NormalizedEntry;
        producer: TokenObservation;
        score: number;
      } | null = null;

      for (let i = j - 1; i >= 0; i -= 1) {
        const sourceEntry = entries[i]!;
        const matchingProducers = sourceEntry.producedTokens.filter(
          (p) =>
            p.fingerprint === consumer.fingerprint &&
            isCandidateToken(p, config.minTokenLength, config.minEntropyBits),
        );

        for (const producer of matchingProducers) {
          const score = scoreProducerMatch(producer, consumer, j - i);
          if (!bestMatch || score > bestMatch.score) {
            bestMatch = { sourceEntry, producer, score };
          }
        }

        // Stop searching further back once we found a high-confidence direct match
        if (bestMatch && bestMatch.score >= 0.9) {
          break;
        }
      }

      if (!bestMatch) continue;

      const sourceClusterId = entryToClusterId[bestMatch.sourceEntry.id]!;
      const sourceStepName = entryStepNames[bestMatch.sourceEntry.id]!;
      const dedupeKey = `${bestMatch.sourceEntry.id}|${bestMatch.producer.path}|${targetEntry.id}|${consumer.path}`;
      if (seenEdgeKeys.has(dedupeKey)) continue;
      seenEdgeKeys.add(dedupeKey);

      const tokenKind = inferTokenKind(bestMatch.producer, consumer);
      const { extractedVarName, n8nExpression } = buildN8nExpression(
        sourceStepName,
        bestMatch.producer,
      );

      const edgeId = `edge_${edges.length + 1}`;
      edges.push({
        id: edgeId,
        sourceEntryId: bestMatch.sourceEntry.id,
        targetEntryId: targetEntry.id,
        sourceClusterId,
        targetClusterId,
        sourceStepName,
        targetStepName,
        sourceLocation: bestMatch.producer.location,
        sourcePath: bestMatch.producer.path,
        sourceKey: bestMatch.producer.keyName,
        targetLocation: consumer.location,
        targetPath: consumer.path,
        targetKey: consumer.keyName,
        tokenKind,
        fingerprint: consumer.fingerprint,
        isSecret: consumer.isSecret || bestMatch.producer.isSecret,
        confidence: bestMatch.score,
        extractedVarName,
        n8nExpression,
        targetBindingLabel: formatTargetBindingLabel(consumer),
      });

      if (tokenKind === 'cursor' && sourceClusterId === targetClusterId) {
        paginationEdgeIds.push(edgeId);
        const clusterObj = allClusters.find((c) => c.id === targetClusterId);
        if (clusterObj && consumer.location === 'request_query') {
          clusterObj.paginationParam = consumer.keyName;
          clusterObj.paginationResponsePath = bestMatch.producer.path;
        }
      }
    }
  }

  // Apply minimal chain slice or excludedClusterIds overrides cleanly
  const excludedSet = new Set(overrides.excludedClusterIds ?? []);
  let activeClusterIds: Set<string>;
  if (overrides.onlyTargetClusterId && allClusters.some((c) => c.id === overrides.onlyTargetClusterId)) {
    const sliceIds = computeMinimalChainClusterIds(allClusters, edges, overrides.onlyTargetClusterId);
    activeClusterIds = new Set(sliceIds.filter((id) => !excludedSet.has(id)));
  } else {
    activeClusterIds = new Set(
      allClusters.map((c) => c.id).filter((id) => !excludedSet.has(id)),
    );
  }

  const activeClusters = allClusters.filter((c) => activeClusterIds.has(c.id));
  const activeEdges = edges.filter(
    (e) => activeClusterIds.has(e.sourceClusterId) && activeClusterIds.has(e.targetClusterId),
  );
  const activePaginationIds = paginationEdgeIds.filter((id) =>
    activeEdges.some((e) => e.id === id),
  );

  const authRootIds = activeClusters.filter((c) => c.role === 'auth_root').map((c) => c.id);
  const csrfHandshakeIds = activeClusters.filter((c) => c.role === 'csrf_handshake').map((c) => c.id);

  const evaluations = evaluateDependencyExpressions(activeEdges, entries);

  return {
    clusters: activeClusters,
    allClusters,
    edges: activeEdges,
    entryToClusterId,
    entryStepNames,
    authRootIds,
    csrfHandshakeIds,
    paginationEdgeIds: activePaginationIds,
    hasAutoRefreshFlow,
    skipped401Count,
    evaluations,
  };
}
