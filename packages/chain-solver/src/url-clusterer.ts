import type { NormalizedEntry, RequestBodyEncoding } from '@har2flow/har-core';
import type { EndpointCluster, EndpointRole, GraphOverrides, PathParamDefinition } from './types.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PREFIXED_ID_RE = /^[a-z]{2,6}_[a-zA-Z0-9]{3,}$/;
const NUMERIC_ID_RE = /^\d{2,}$/;
const HEX_ID_RE = /^[0-9a-f]{8,}$/i;

function detectSegmentFormat(values: string[]): PathParamDefinition['sampleFormat'] {
  if (values.every((v) => UUID_RE.test(v))) return 'uuid';
  if (values.every((v) => NUMERIC_ID_RE.test(v))) return 'numeric';
  if (values.every((v) => PREFIXED_ID_RE.test(v))) return 'prefixed_id';
  if (values.every((v) => HEX_ID_RE.test(v))) return 'hex';
  return 'string';
}

function isStrongIdLiteral(segment: string): boolean {
  return (
    UUID_RE.test(segment) ||
    PREFIXED_ID_RE.test(segment) ||
    NUMERIC_ID_RE.test(segment) ||
    (HEX_ID_RE.test(segment) && /\d/.test(segment))
  );
}

function singularize(word: string): string {
  const clean = word.replace(/[^a-zA-Z0-9]/g, '');
  if (!clean) return 'item';
  if (clean.endsWith('ies') && clean.length > 4) {
    return `${clean.slice(0, -3)}y`;
  }
  if (clean.endsWith('ses') && clean.length > 4) {
    return clean.slice(0, -2);
  }
  if (clean.endsWith('s') && !clean.endsWith('ss') && clean.length > 2) {
    return clean.slice(0, -1);
  }
  return clean;
}

function toCamelCase(raw: string): string {
  const parts = raw
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'param';
  return parts
    .map((p, idx) =>
      idx === 0
        ? p.charAt(0).toLowerCase() + p.slice(1)
        : p.charAt(0).toUpperCase() + p.slice(1),
    )
    .join('');
}

function toPascalToken(raw: string): string {
  return raw
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase())
    .join('_');
}

function deriveParamName(
  segments: string[],
  idx: number,
  usedNames: Set<string>,
): string {
  const prev = idx > 0 ? segments[idx - 1]! : '';
  const isVersionSegment = /^v\d+$/i.test(prev) || prev === 'api';
  const base = !prev || isVersionSegment ? 'resource' : singularize(prev);
  let candidate = `${toCamelCase(base)}Id`;
  let counter = 2;
  while (usedNames.has(candidate)) {
    candidate = `${toCamelCase(base)}Id${counter}`;
    counter += 1;
  }
  usedNames.add(candidate);
  return candidate;
}

function classifyEndpointRole(entries: NormalizedEntry[], parameterizedPath: string): EndpointRole {
  const first = entries[0]!;
  const pathLower = parameterizedPath.toLowerCase();

  const producesAuthToken = entries.some((e) =>
    e.producedTokens.some(
      (t) =>
        t.tokenHint === 'jwt' ||
        t.tokenHint === 'oauth_token' ||
        t.tokenHint === 'session_cookie',
    ),
  );
  const isAuthPath =
    /\/(auth|login|signin|sign-in|oauth|token|session)\b/.test(pathLower);

  if (isAuthPath && (producesAuthToken || first.method === 'POST')) {
    return 'auth_root';
  }

  const producesCsrfHtml = entries.some(
    (e) => e.htmlCsrfTokens.length > 0 || (e.method === 'GET' && e.producedTokens.some((t) => t.tokenHint === 'csrf')),
  );
  if (producesCsrfHtml) {
    return 'csrf_handshake';
  }

  if (first.graphql) {
    return first.graphql.operationType === 'mutation' ? 'state_mutation' : 'read_query';
  }

  if (first.method === 'GET' || first.method === 'HEAD') {
    return 'read_query';
  }

  return 'state_mutation';
}

function buildOperationId(
  method: string,
  parameterizedPath: string,
  graphqlOp: string | undefined,
  usedIds: Set<string>,
): string {
  if (graphqlOp) {
    const base = toCamelCase(`gql ${graphqlOp}`);
    let candidate = base;
    let i = 2;
    while (usedIds.has(candidate)) {
      candidate = `${base}${i}`;
      i += 1;
    }
    usedIds.add(candidate);
    return candidate;
  }

  const segments = parameterizedPath
    .split('/')
    .filter(Boolean)
    .filter((s) => !/^api$/i.test(s) && !/^v\d+$/i.test(s));

  const words: string[] = [method.toLowerCase()];
  for (const seg of segments) {
    if (seg.startsWith('{') && seg.endsWith('}')) {
      words.push('by');
      words.push(seg.slice(1, -1));
    } else {
      words.push(seg);
    }
  }
  const base = toCamelCase(words.join(' ')) || 'callEndpoint';
  let candidate = base;
  let i = 2;
  while (usedIds.has(candidate)) {
    candidate = `${base}${i}`;
    i += 1;
  }
  usedIds.add(candidate);
  return candidate;
}

export function filter401RetryDuplicates(entries: NormalizedEntry[]): {
  filtered: NormalizedEntry[];
  hasAutoRefreshFlow: boolean;
  skipped401Count: number;
} {
  const toSkip = new Set<string>();
  let hasAutoRefreshFlow = false;

  for (let i = 0; i < entries.length; i += 1) {
    const curr = entries[i]!;
    if (curr.status !== 401) continue;

    // Look ahead for an auth/refresh call followed by a 2xx retry of the same method + pathname
    let sawRefresh = false;
    for (let j = i + 1; j < entries.length && j <= i + 5; j += 1) {
      const next = entries[j]!;
      const pLower = next.pathname.toLowerCase();
      if (
        next.method === 'POST' &&
        (pLower.includes('oauth') || pLower.includes('refresh') || pLower.includes('token') || pLower.includes('auth')) &&
        next.status >= 200 &&
        next.status < 300
      ) {
        sawRefresh = true;
      }
      if (
        sawRefresh &&
        next.method === curr.method &&
        next.origin === curr.origin &&
        next.pathname === curr.pathname &&
        next.status >= 200 &&
        next.status < 300
      ) {
        toSkip.add(curr.id);
        hasAutoRefreshFlow = true;
        break;
      }
    }
  }

  return {
    filtered: entries.filter((e) => !toSkip.has(e.id)),
    hasAutoRefreshFlow,
    skipped401Count: toSkip.size,
  };
}

export function clusterEndpoints(
  entries: NormalizedEntry[],
  linkedPathSegments: Map<string, Set<number>> = new Map(),
  overrides: GraphOverrides = {},
): EndpointCluster[] {
  // Bucket entries by (method, origin, segmentCount, graphqlOp) preserving structural identity
  const buckets = new Map<string, NormalizedEntry[]>();

  for (const entry of entries) {
    const gqlKey = entry.graphql ? `gql:${entry.graphql.operationName}` : '';
    const key = `${entry.method}::${entry.origin}::${entry.pathSegments.length}::${gqlKey}`;
    const list = buckets.get(key) ?? [];
    list.push(entry);
    buckets.set(key, list);
  }

  // Sub-partition buckets whose static prefix segments differ (e.g. /api/v1/users vs /api/v1/orders)
  const refinedGroups: NormalizedEntry[][] = [];
  for (const group of buckets.values()) {
    if (group.length === 1) {
      refinedGroups.push(group);
      continue;
    }

    const subBuckets = new Map<string, NormalizedEntry[]>();
    for (const entry of group) {
      const skeleton = entry.pathSegments
        .map((seg, idx) => {
          const isLinked = linkedPathSegments.get(entry.id)?.has(idx) ?? false;
          return isStrongIdLiteral(seg) || isLinked ? '*' : seg.toLowerCase();
        })
        .join('/');
      const list = subBuckets.get(skeleton) ?? [];
      list.push(entry);
      subBuckets.set(skeleton, list);
    }

    // Also split if two entries share skeleton length but differ in static non-ID segments
    for (const subGroup of subBuckets.values()) {
      refinedGroups.push(subGroup);
    }
  }

  // Sort groups chronologically by their first appearance
  refinedGroups.sort((a, b) => a[0]!.timestampMs - b[0]!.timestampMs);

  const usedOperationIds = new Set<string>();
  const usedStepNames = new Set<string>();
  const clusters: EndpointCluster[] = [];

  refinedGroups.forEach((group, groupIdx) => {
    const clusterId = `cluster_${groupIdx + 1}`;
    const first = group[0]!;
    const segCount = first.pathSegments.length;
    const usedParamNames = new Set<string>();
    const pathParams: PathParamDefinition[] = [];
    const templateSegments: string[] = [];
    const customParams = overrides.paramNameOverrides?.[clusterId] ?? {};

    for (let idx = 0; idx < segCount; idx += 1) {
      const valuesAtIdx = group.map((e) => e.pathSegments[idx]!);
      const distinct = Array.from(new Set(valuesAtIdx));
      const anyLinked = group.some((e) => linkedPathSegments.get(e.id)?.has(idx));
      const looksDynamic =
        distinct.some((v) => isStrongIdLiteral(v)) ||
        (distinct.length > 1 && idx > 0) ||
        anyLinked;

      if (looksDynamic) {
        const defaultName = deriveParamName(first.pathSegments, idx, usedParamNames);
        const paramName = customParams[defaultName] ?? defaultName;
        pathParams.push({
          name: paramName,
          segmentIndex: idx,
          observedValues: distinct,
          sampleFormat: detectSegmentFormat(distinct),
        });
        templateSegments.push(`{${paramName}}`);
      } else {
        templateSegments.push(first.pathSegments[idx]!);
      }
    }

    const parameterizedPath = `/${templateSegments.join('/')}`;
    const role = classifyEndpointRole(group, parameterizedPath);
    const gqlOp = first.graphql?.operationName;
    const defaultOperationId = buildOperationId(first.method, parameterizedPath, gqlOp, usedOperationIds);
    const operationId = overrides.operationIdOverrides?.[clusterId]?.trim() || defaultOperationId;

    const pathLabel = templateSegments
      .filter((s) => !s.startsWith('{') && !/^api$/i.test(s) && !/^v\d+$/i.test(s))
      .slice(-2)
      .map(toPascalToken)
      .filter(Boolean)
      .join('_') || 'Root';

    let stepName =
      overrides.stepNameOverrides?.[clusterId]?.trim() ||
      `Step_${groupIdx + 1}_${toPascalToken(first.method)}_${gqlOp ? toPascalToken(gqlOp) : pathLabel}`;
    let stepSuffix = 2;
    while (usedStepNames.has(stepName)) {
      stepName = `${stepName}_${stepSuffix}`;
      stepSuffix += 1;
    }
    usedStepNames.add(stepName);

    const queryKeySet = new Set<string>();
    for (const e of group) {
      for (const k of Object.keys(e.queryParams)) {
        queryKeySet.add(k);
      }
    }

    const requestBodyEncoding: RequestBodyEncoding =
      group.find((e) => e.requestBodyEncoding !== 'none')?.requestBodyEncoding ?? 'none';

    const isPaginationEndpoint =
      queryKeySet.has('cursor') ||
      queryKeySet.has('page') ||
      queryKeySet.has('next_cursor') ||
      group.some((e) =>
        e.producedTokens.some((t) => t.tokenHint === 'cursor'),
      );

    clusters.push({
      id: clusterId,
      operationId,
      stepName,
      role,
      method: first.method,
      origin: first.origin,
      parameterizedPath,
      pathParams,
      queryParamKeys: Array.from(queryKeySet),
      entryIds: group.map((e) => e.id),
      entries: group,
      graphqlOperationName: gqlOp,
      graphqlOperationType: first.graphql?.operationType,
      requestBodyEncoding,
      isPaginationEndpoint,
    });
  });

  return clusters;
}
