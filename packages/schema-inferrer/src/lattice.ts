import type { InferredTypeNode, StringFormat } from './types.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ISO_DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_RE = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i;
const URI_RE = /^https?:\/\/[^\s/$.?#].[^\s]*$/i;
const JWT_RE = /^eyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]*$/;

export function detectStringFormat(value: string): StringFormat | undefined {
  if (value.startsWith('{{$env.')) return undefined;
  if (UUID_RE.test(value)) return 'uuid';
  if (ISO_DATETIME_RE.test(value)) return 'datetime';
  if (ISO_DATE_RE.test(value)) return 'date';
  if (EMAIL_RE.test(value)) return 'email';
  if (URI_RE.test(value)) return 'uri';
  if (JWT_RE.test(value)) return 'jwt';
  return undefined;
}

function isEnumLikeString(value: string): boolean {
  if (value.startsWith('{{$env.')) return false;
  if (value.length === 0 || value.length > 32) return false;
  // Upper/lower snake or short status words
  return /^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/.test(value);
}

export function inferNodeFromValue(value: unknown): InferredTypeNode {
  if (value === null) {
    return { kind: 'null', nullable: true };
  }
  if (value === undefined) {
    return { kind: 'unknown' };
  }
  if (typeof value === 'boolean') {
    return { kind: 'boolean' };
  }
  if (typeof value === 'number') {
    if (Number.isInteger(value)) {
      return { kind: 'integer', min: value, max: value };
    }
    return { kind: 'number', min: value, max: value };
  }
  if (typeof value === 'string') {
    const format = detectStringFormat(value);
    const enumCandidate = !format && isEnumLikeString(value);
    return {
      kind: 'string',
      format,
      observedValues: enumCandidate ? [value] : [],
      enumCandidate,
    };
  }
  if (Array.isArray(value)) {
    if (value.length === 0) {
      return { kind: 'array', items: { kind: 'unknown' } };
    }
    let acc = inferNodeFromValue(value[0]);
    for (let i = 1; i < value.length; i += 1) {
      acc = joinTypeNodes(acc, inferNodeFromValue(value[i]));
    }
    return { kind: 'array', items: acc };
  }
  if (typeof value === 'object') {
    const properties: Record<string, { schema: InferredTypeNode; optional: boolean }> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      properties[k] = {
        schema: inferNodeFromValue(v),
        optional: false,
      };
    }
    return { kind: 'object', properties };
  }
  return { kind: 'unknown' };
}

function withNullable(node: InferredTypeNode): InferredTypeNode {
  return { ...node, nullable: true };
}

export function joinTypeNodes(a: InferredTypeNode, b: InferredTypeNode): InferredTypeNode {
  if (a.kind === 'unknown') return b;
  if (b.kind === 'unknown') return a;

  const nullable = Boolean(a.nullable || b.nullable || a.kind === 'null' || b.kind === 'null');

  if (a.kind === 'null') return withNullable(b);
  if (b.kind === 'null') return withNullable(a);

  if (a.kind === 'boolean' && b.kind === 'boolean') {
    return { kind: 'boolean', nullable };
  }

  if (
    (a.kind === 'integer' || a.kind === 'number') &&
    (b.kind === 'integer' || b.kind === 'number')
  ) {
    const kind = a.kind === 'integer' && b.kind === 'integer' ? 'integer' : 'number';
    return {
      kind,
      min: Math.min(a.min, b.min),
      max: Math.max(a.max, b.max),
      nullable,
    };
  }

  if (a.kind === 'string' && b.kind === 'string') {
    const format = a.format && a.format === b.format ? a.format : undefined;
    const mergedVals = Array.from(new Set([...a.observedValues, ...b.observedValues])).slice(0, 12);
    const enumCandidate =
      Boolean(a.enumCandidate && b.enumCandidate) &&
      !format &&
      mergedVals.length >= 1 &&
      mergedVals.length <= 6;
    return {
      kind: 'string',
      format,
      observedValues: enumCandidate ? mergedVals : [],
      enumCandidate,
      nullable,
    };
  }

  if (a.kind === 'array' && b.kind === 'array') {
    return {
      kind: 'array',
      items: joinTypeNodes(a.items, b.items),
      nullable,
    };
  }

  if (a.kind === 'object' && b.kind === 'object') {
    const allKeys = new Set([...Object.keys(a.properties), ...Object.keys(b.properties)]);
    const properties: Record<string, { schema: InferredTypeNode; optional: boolean }> = {};
    for (const key of allKeys) {
      const propA = a.properties[key];
      const propB = b.properties[key];
      if (propA && propB) {
        properties[key] = {
          schema: joinTypeNodes(propA.schema, propB.schema),
          optional: propA.optional || propB.optional,
        };
      } else if (propA) {
        properties[key] = {
          schema: propA.schema,
          optional: true,
        };
      } else if (propB) {
        properties[key] = {
          schema: propB.schema,
          optional: true,
        };
      }
    }
    return { kind: 'object', properties, nullable };
  }

  // Union flattening
  const variantsA = a.kind === 'union' ? a.variants : [a];
  const variantsB = b.kind === 'union' ? b.variants : [b];
  const combined: InferredTypeNode[] = [...variantsA];
  for (const vb of variantsB) {
    if (!combined.some((va) => va.kind === vb.kind)) {
      combined.push(vb);
    }
  }
  return { kind: 'union', variants: combined, nullable };
}

export function inferJoinedSchema(samples: unknown[]): InferredTypeNode | null {
  const nonNullish = samples.filter((s) => s !== undefined && s !== null);
  if (nonNullish.length === 0) return null;
  let acc = inferNodeFromValue(nonNullish[0]);
  for (let i = 1; i < nonNullish.length; i += 1) {
    acc = joinTypeNodes(acc, inferNodeFromValue(nonNullish[i]));
  }
  return acc;
}
