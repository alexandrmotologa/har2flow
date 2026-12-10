import type { NormalizedEntry } from '@har2flow/har-core';
import type { DependencyEdge, ExpressionEvaluationResult } from './types.js';

function resolveJsonPath(root: unknown, jsonPath: string): unknown {
  if (!root || typeof root !== 'object') return undefined;
  const cleaned = jsonPath.replace(/^\$\.?/, '');
  if (!cleaned) return root;

  const tokens: Array<string | number> = [];
  const tokenRe = /([^.[\]]+)|\[(\d+|"[^"]+")\]/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(cleaned)) !== null) {
    if (match[1] !== undefined) {
      tokens.push(match[1]);
    } else if (match[2] !== undefined) {
      const inner = match[2];
      if (inner.startsWith('"') && inner.endsWith('"')) {
        tokens.push(inner.slice(1, -1));
      } else {
        tokens.push(Number.parseInt(inner, 10));
      }
    }
  }

  let current: unknown = root;
  for (const tok of tokens) {
    if (current === null || current === undefined) return undefined;
    if (typeof tok === 'number') {
      if (!Array.isArray(current)) return undefined;
      current = current[tok];
    } else if (typeof current === 'object') {
      current = (current as Record<string, unknown>)[tok];
    } else {
      return undefined;
    }
  }
  return current;
}

export function evaluateDependencyExpressions(
  edges: DependencyEdge[],
  entries: NormalizedEntry[],
): ExpressionEvaluationResult[] {
  const entryMap = new Map(entries.map((e) => [e.id, e]));

  return edges.map((edge) => {
    const sourceEntry = entryMap.get(edge.sourceEntryId);
    if (!sourceEntry) {
      return {
        edgeId: edge.id,
        n8nExpression: edge.n8nExpression,
        sourceValuePreview: 'unavailable',
        targetBindingLabel: edge.targetBindingLabel,
        verified: false,
        note: 'Source entry missing',
      };
    }

    let resolved: unknown;
    let note = '';

    if (edge.sourceLocation === 'response_json') {
      resolved = resolveJsonPath(sourceEntry.responseBody, edge.sourcePath);
      note = `Resolved from JSONPath ${edge.sourcePath}`;
    } else if (edge.sourceLocation === 'set_cookie') {
      resolved = sourceEntry.responseCookies[edge.sourceKey];
      note = `Extracted from Set-Cookie ${edge.sourceKey}`;
    } else if (edge.sourceLocation === 'response_header') {
      const targetHeader = Object.entries(sourceEntry.responseHeaders).find(
        ([k]) => k.toLowerCase() === edge.sourceKey.toLowerCase(),
      );
      resolved = targetHeader?.[1];
      note = `Extracted from response header ${edge.sourceKey}`;
    } else if (edge.sourceLocation === 'html_meta' || edge.sourceLocation === 'html_input') {
      const htmlTok = sourceEntry.htmlCsrfTokens.find((t) => t.name === edge.sourceKey);
      resolved = htmlTok?.maskedValue;
      note = `Extracted from HTML selector ${edge.sourcePath}`;
    }

    const preview =
      resolved === undefined
        ? 'undefined'
        : typeof resolved === 'string'
          ? resolved
          : JSON.stringify(resolved);

    return {
      edgeId: edge.id,
      n8nExpression: edge.n8nExpression,
      sourceValuePreview: preview,
      targetBindingLabel: edge.targetBindingLabel,
      verified: resolved !== undefined && preview !== 'undefined',
      note,
    };
  });
}
