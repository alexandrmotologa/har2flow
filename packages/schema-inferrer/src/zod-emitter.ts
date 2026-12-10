import type { EndpointSchemaBundle, InferredTypeNode } from './types.js';

function toPascalCase(raw: string): string {
  return raw
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join('');
}

function formatPropertyKey(key: string): string {
  return /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(key) ? key : JSON.stringify(key);
}

export function renderZodNode(node: InferredTypeNode, indent = 0, sampleCount = 1): string {
  const pad = '  '.repeat(indent);
  const innerPad = '  '.repeat(indent + 1);
  let expr: string;

  switch (node.kind) {
    case 'null':
      return 'z.null()';
    case 'boolean':
      expr = 'z.boolean()';
      break;
    case 'integer':
      expr = 'z.number().int()';
      break;
    case 'number':
      expr = 'z.number()';
      break;
    case 'string': {
      if (node.format === 'uuid') {
        expr = 'z.string().uuid()';
      } else if (node.format === 'datetime') {
        expr = 'z.string().datetime()';
      } else if (node.format === 'email') {
        expr = 'z.string().email()';
      } else if (node.format === 'uri') {
        expr = 'z.string().url()';
      } else if (
        node.enumCandidate &&
        sampleCount >= 2 &&
        node.observedValues.length >= 2 &&
        node.observedValues.length <= 6
      ) {
        const enumVals = node.observedValues.map((v) => JSON.stringify(v)).join(', ');
        expr = `z.enum([${enumVals}])`;
      } else {
        expr = 'z.string()';
      }
      break;
    }
    case 'array':
      expr = `z.array(${renderZodNode(node.items, indent, sampleCount)})`;
      break;
    case 'object': {
      const entries = Object.entries(node.properties);
      if (entries.length === 0) {
        expr = 'z.record(z.unknown())';
      } else {
        const lines = entries.map(([key, prop]) => {
          const rendered = renderZodNode(prop.schema, indent + 1, sampleCount);
          const opt = prop.optional ? '.optional()' : '';
          return `${innerPad}${formatPropertyKey(key)}: ${rendered}${opt},`;
        });
        expr = `z.object({\n${lines.join('\n')}\n${pad}})`;
      }
      break;
    }
    case 'union':
      expr = `z.union([${node.variants.map((v) => renderZodNode(v, indent, sampleCount)).join(', ')}])`;
      break;
    default:
      expr = 'z.unknown()';
      break;
  }

  if (node.nullable) {
    expr += '.nullable()';
  }
  return expr;
}

export function renderEndpointZodBlock(
  bundle: Omit<EndpointSchemaBundle, 'zodBlock'>,
  sampleCount: number,
): string {
  const baseName = toPascalCase(bundle.operationId);
  const parts: string[] = [
    `// ${bundle.method} ${bundle.path} (${bundle.role})`,
  ];

  const inputProps: string[] = [];
  if (bundle.pathParamSchema && bundle.pathParamSchema.kind === 'object') {
    for (const [k, prop] of Object.entries(bundle.pathParamSchema.properties)) {
      inputProps.push(`  ${formatPropertyKey(k)}: ${renderZodNode(prop.schema, 1, sampleCount)},`);
    }
  }
  if (bundle.querySchema && bundle.querySchema.kind === 'object') {
    for (const [k, prop] of Object.entries(bundle.querySchema.properties)) {
      const opt = prop.optional ? '.optional()' : '';
      inputProps.push(`  ${formatPropertyKey(k)}: ${renderZodNode(prop.schema, 1, sampleCount)}${opt},`);
    }
  }
  if (bundle.requestBodySchema) {
    inputProps.push(`  body: ${renderZodNode(bundle.requestBodySchema, 1, sampleCount)},`);
  }

  if (inputProps.length > 0) {
    parts.push(`export const ${baseName}InputSchema = z.object({\n${inputProps.join('\n')}\n});`);
    parts.push(`export type ${baseName}Input = z.infer<typeof ${baseName}InputSchema>;`);
  } else {
    parts.push(`export const ${baseName}InputSchema = z.object({});`);
    parts.push(`export type ${baseName}Input = z.infer<typeof ${baseName}InputSchema>;`);
  }

  if (bundle.responseBodySchema) {
    parts.push(
      `export const ${baseName}ResponseSchema = ${renderZodNode(bundle.responseBodySchema, 0, sampleCount)};`,
    );
    parts.push(`export type ${baseName}Response = z.infer<typeof ${baseName}ResponseSchema>;`);
  }

  return parts.join('\n');
}
