import type { EndpointSchemaBundle, InferredTypeNode, SecuritySchemeSummary } from './types.js';

function toOpenApiSchema(node: InferredTypeNode, sampleCount = 1): Record<string, unknown> {
  const nullable = Boolean(node.nullable && node.kind !== 'null');
  let schema: Record<string, unknown>;

  switch (node.kind) {
    case 'null':
      return { type: 'null' };
    case 'boolean':
      schema = { type: 'boolean' };
      break;
    case 'integer':
      schema = { type: 'integer', minimum: node.min, maximum: node.max };
      break;
    case 'number':
      schema = { type: 'number', minimum: node.min, maximum: node.max };
      break;
    case 'string': {
      schema = { type: 'string' };
      if (node.format) {
        schema.format = node.format === 'datetime' ? 'date-time' : node.format;
      } else if (
        node.enumCandidate &&
        sampleCount >= 2 &&
        node.observedValues.length >= 2 &&
        node.observedValues.length <= 6
      ) {
        schema.enum = node.observedValues;
      }
      break;
    }
    case 'array':
      schema = {
        type: 'array',
        items: toOpenApiSchema(node.items, sampleCount),
      };
      break;
    case 'object': {
      const properties: Record<string, unknown> = {};
      const required: string[] = [];
      for (const [k, prop] of Object.entries(node.properties)) {
        properties[k] = toOpenApiSchema(prop.schema, sampleCount);
        if (!prop.optional) required.push(k);
      }
      schema = {
        type: 'object',
        properties,
        ...(required.length > 0 ? { required } : {}),
      };
      break;
    }
    case 'union':
      schema = {
        anyOf: node.variants.map((v) => toOpenApiSchema(v, sampleCount)),
      };
      break;
    default:
      schema = {};
      break;
  }

  if (nullable && typeof schema.type === 'string') {
    schema.type = [schema.type, 'null'];
  }
  return schema;
}

function serializeYamlScalar(val: unknown): string {
  if (val === null) return 'null';
  if (typeof val === 'boolean' || typeof val === 'number') return String(val);
  const str = String(val);
  if (
    str === '' ||
    /[:#{}[\],&*!|>'"%@`\n]/.test(str) ||
    /^(true|false|null|yes|no|on|off)$/i.test(str) ||
    /^\d/.test(str) ||
    str.startsWith(' ') ||
    str.endsWith(' ')
  ) {
    return JSON.stringify(str);
  }
  return str;
}

export function toYamlString(value: unknown, indent = 0): string {
  const pad = '  '.repeat(indent);

  if (value === null || typeof value !== 'object') {
    return serializeYamlScalar(value);
  }

  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    return value
      .map((item) => {
        if (item !== null && typeof item === 'object') {
          const inner = toYamlString(item, indent + 1);
          const lines = inner.split('\n');
          return `${pad}- ${lines[0]!.trimStart()}\n${lines.slice(1).join('\n')}`.trimEnd();
        }
        return `${pad}- ${serializeYamlScalar(item)}`;
      })
      .join('\n');
  }

  const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined);
  if (entries.length === 0) return '{}';

  return entries
    .map(([key, val]) => {
      const safeKey = /^[a-zA-Z0-9_.-]+$/.test(key) ? key : JSON.stringify(key);
      if (val !== null && typeof val === 'object') {
        if (Array.isArray(val) && val.length === 0) {
          return `${pad}${safeKey}: []`;
        }
        if (!Array.isArray(val) && Object.keys(val).length === 0) {
          return `${pad}${safeKey}: {}`;
        }
        return `${pad}${safeKey}:\n${toYamlString(val, indent + 1)}`;
      }
      return `${pad}${safeKey}: ${serializeYamlScalar(val)}`;
    })
    .join('\n');
}

export function buildOpenApiSpec(params: {
  title: string;
  version: string;
  baseUrl: string;
  securitySchemes: SecuritySchemeSummary[];
  endpoints: EndpointSchemaBundle[];
  sampleCounts: Record<string, number>;
}): { openApiObject: Record<string, unknown>; openApiYaml: string } {
  const paths: Record<string, Record<string, unknown>> = {};

  for (const ep of params.endpoints) {
    const sampleCount = params.sampleCounts[ep.clusterId] ?? 1;
    const pathObj = paths[ep.path] ?? {};
    const methodKey = ep.method.toLowerCase();

    const parameters: Array<Record<string, unknown>> = [];
    if (ep.pathParamSchema && ep.pathParamSchema.kind === 'object') {
      for (const [k, prop] of Object.entries(ep.pathParamSchema.properties)) {
        parameters.push({
          name: k,
          in: 'path',
          required: true,
          schema: toOpenApiSchema(prop.schema, sampleCount),
        });
      }
    }
    if (ep.querySchema && ep.querySchema.kind === 'object') {
      for (const [k, prop] of Object.entries(ep.querySchema.properties)) {
        parameters.push({
          name: k,
          in: 'query',
          required: !prop.optional,
          schema: toOpenApiSchema(prop.schema, sampleCount),
        });
      }
    }

    const operation: Record<string, unknown> = {
      operationId: ep.operationId,
      summary: `${ep.method} ${ep.path}`,
      tags: [ep.role],
      ...(parameters.length > 0 ? { parameters } : {}),
    };

    if (ep.requestBodySchema) {
      operation.requestBody = {
        required: true,
        content: {
          'application/json': {
            schema: toOpenApiSchema(ep.requestBodySchema, sampleCount),
          },
        },
      };
    }

    operation.responses = {
      [String(ep.responseStatus || 200)]: {
        description: 'Observed captured response',
        ...(ep.responseBodySchema
          ? {
              content: {
                'application/json': {
                  schema: toOpenApiSchema(ep.responseBodySchema, sampleCount),
                },
              },
            }
          : {}),
      },
    };

    pathObj[methodKey] = operation;
    paths[ep.path] = pathObj;
  }

  const securityComponents: Record<string, unknown> = {};
  for (const s of params.securitySchemes) {
    securityComponents[s.id] =
      s.type === 'http'
        ? { type: 'http', scheme: s.scheme, description: s.description }
        : { type: 'apiKey', in: s.in, name: s.name, description: s.description };
  }

  const openApiObject: Record<string, unknown> = {
    openapi: '3.1.0',
    info: {
      title: params.title,
      version: params.version,
      description: 'Reverse-engineered API specification inferred locally by har2flow.',
    },
    servers: [{ url: params.baseUrl || 'https://api.example.com' }],
    paths,
    ...(Object.keys(securityComponents).length > 0
      ? { components: { securitySchemes: securityComponents } }
      : {}),
  };

  return {
    openApiObject,
    openApiYaml: `${toYamlString(openApiObject)}\n`,
  };
}
