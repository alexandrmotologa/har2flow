import type { DependencyGraph } from '@har2flow/chain-solver';
import type { HarPipelineResult } from '@har2flow/har-core';
import { inferJoinedSchema, inferNodeFromValue } from './lattice.js';
import { buildOpenApiSpec } from './openapi-emitter.js';
import type {
  EndpointSchemaBundle,
  InferredApiSpec,
  InferredTypeNode,
  SecuritySchemeSummary,
} from './types.js';
import { renderEndpointZodBlock } from './zod-emitter.js';

export * from './types.js';
export * from './lattice.js';
export * from './zod-emitter.js';
export * from './openapi-emitter.js';

function detectSecuritySchemes(pipeline: HarPipelineResult): SecuritySchemeSummary[] {
  const schemes: SecuritySchemeSummary[] = [];
  const seen = new Set<string>();

  for (const secret of pipeline.secrets) {
    if (secret.kind === 'jwt' || secret.kind === 'bearer_token') {
      if (!seen.has('bearerAuth')) {
        seen.add('bearerAuth');
        schemes.push({
          id: 'bearerAuth',
          type: 'http',
          scheme: 'bearer',
          description: 'Bearer / JWT token observed in Authorization headers.',
        });
      }
    } else if (secret.kind === 'basic_auth') {
      if (!seen.has('basicAuth')) {
        seen.add('basicAuth');
        schemes.push({
          id: 'basicAuth',
          type: 'http',
          scheme: 'basic',
          description: 'HTTP Basic credentials observed in Authorization headers.',
        });
      }
    } else if (secret.kind === 'session_cookie') {
      const id = `cookie_${secret.keyName.replace(/[^a-zA-Z0-9_]/g, '_')}`;
      if (!seen.has(id)) {
        seen.add(id);
        schemes.push({
          id,
          type: 'apiKey',
          in: 'cookie',
          name: secret.keyName,
          description: `Session cookie (${secret.keyName}) propagated across portal calls.`,
        });
      }
    } else if (secret.kind === 'csrf_token') {
      if (!seen.has('csrfHeader')) {
        seen.add('csrfHeader');
        schemes.push({
          id: 'csrfHeader',
          type: 'apiKey',
          in: 'header',
          name: secret.keyName.toLowerCase().includes('csrf') ? secret.keyName : 'x-csrf-token',
          description: 'Dynamic CSRF token extracted from handshake response.',
        });
      }
    } else if (secret.kind === 'api_key' && secret.location === 'request_header') {
      const id = `header_${secret.keyName.replace(/[^a-zA-Z0-9_]/g, '_')}`;
      if (!seen.has(id)) {
        seen.add(id);
        schemes.push({
          id,
          type: 'apiKey',
          in: 'header',
          name: secret.keyName,
          description: `API key header (${secret.keyName}).`,
        });
      }
    }
  }

  return schemes;
}

export function inferApiSchemas(
  pipeline: HarPipelineResult,
  graph: DependencyGraph,
): InferredApiSpec {
  const primaryHost = (() => {
    try {
      return new URL(pipeline.primaryOrigin || 'https://portal.example.com').hostname;
    } catch {
      return 'portal.example.com';
    }
  })();

  const title = pipeline.config.name || `${primaryHost} Reverse-Engineered API`;
  const securitySchemes = detectSecuritySchemes(pipeline);
  const endpoints: EndpointSchemaBundle[] = [];
  const sampleCounts: Record<string, number> = {};

  for (const cluster of graph.clusters) {
    sampleCounts[cluster.id] = cluster.entries.length;

    let pathParamSchema: InferredTypeNode | null = null;
    if (cluster.pathParams.length > 0) {
      const props: Record<string, { schema: InferredTypeNode; optional: boolean }> = {};
      for (const pp of cluster.pathParams) {
        const format = pp.sampleFormat === 'uuid' ? 'uuid' : undefined;
        props[pp.name] = {
          schema: {
            kind: 'string',
            format,
            observedValues: [],
            enumCandidate: false,
          },
          optional: false,
        };
      }
      pathParamSchema = { kind: 'object', properties: props };
    }

    const queryObjects = cluster.entries
      .map((e) => e.queryParams)
      .filter((q) => Object.keys(q).length > 0);
    const querySchema = queryObjects.length > 0 ? inferJoinedSchema(queryObjects) : null;

    const reqBodies = cluster.entries
      .map((e) => e.requestBody)
      .filter((b) => b !== null && b !== undefined);
    const requestBodySchema = reqBodies.length > 0 ? inferJoinedSchema(reqBodies) : null;

    const resBodies = cluster.entries
      .map((e) => e.responseBody)
      .filter((b) => b !== null && b !== undefined && typeof b === 'object');
    const responseBodySchema =
      resBodies.length > 0
        ? inferJoinedSchema(resBodies)
        : cluster.entries[0]?.htmlCsrfTokens.length
          ? inferNodeFromValue({
              csrfToken: cluster.entries[0]!.htmlCsrfTokens[0]!.maskedValue,
            })
          : null;

    const firstStatus = cluster.entries[0]?.status ?? 200;
    const baseBundle = {
      clusterId: cluster.id,
      operationId: cluster.operationId,
      method: cluster.method,
      path: cluster.parameterizedPath,
      role: cluster.role,
      pathParamSchema,
      querySchema,
      requestBodySchema,
      responseBodySchema,
      responseStatus: firstStatus,
    };

    const zodBlock = renderEndpointZodBlock(baseBundle, cluster.entries.length);
    endpoints.push({ ...baseBundle, zodBlock });
  }

  const zodFileContent = [
    `import { z } from 'zod';`,
    ``,
    `// Generated locally by har2flow for ${primaryHost}`,
    ``,
    ...endpoints.map((ep) => ep.zodBlock),
    ``,
  ].join('\n\n');

  const { openApiObject, openApiYaml } = buildOpenApiSpec({
    title,
    version: '1.0.0',
    baseUrl: pipeline.primaryOrigin,
    securitySchemes,
    endpoints,
    sampleCounts,
  });

  return {
    title,
    version: '1.0.0',
    baseUrl: pipeline.primaryOrigin,
    securitySchemes,
    endpoints,
    zodFileContent,
    openApiObject,
    openApiYaml,
  };
}
