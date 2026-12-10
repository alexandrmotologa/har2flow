import type { DependencyEdge, DependencyGraph, EndpointCluster } from '@har2flow/chain-solver';
import type { HarPipelineResult } from '@har2flow/har-core';
import type { InferredApiSpec } from '@har2flow/schema-inferrer';
import type { McpServerBundle } from './types.js';

function sanitizePkgName(raw: string): string {
  const clean = raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return clean ? `${clean}-mcp` : 'har2flow-portal-mcp';
}

function toPascal(raw: string): string {
  return raw
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join('');
}

function toSnakeToolName(raw: string): string {
  return raw
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .toLowerCase()
    .replace(/^_+|_+$/g, '');
}

function renderEnvKey(raw: string): string {
  return raw.replace(/^\{\{\$env\.([A-Z0-9_]+)\}\}$/, '$1');
}

function renderAuthBootstrapCode(
  authClusters: EndpointCluster[],
  csrfClusters: EndpointCluster[],
  edges: DependencyEdge[],
): string {
  const steps: string[] = [];

  for (const cluster of [...authClusters, ...csrfClusters]) {
    const sample = cluster.entries[0]!;
    const outgoing = edges.filter((e) => e.sourceClusterId === cluster.id);
    const isFormUrlEncoded = cluster.requestBodyEncoding === 'form-urlencoded';
    const bodyExpr =
      sample.requestBody && typeof sample.requestBody === 'object'
        ? JSON.stringify(sample.requestBody).replace(
            /"\{\{\$env\.([A-Z0-9_]+)\}\}"/g,
            'process.env.$1 ?? ""',
          )
        : null;

    const lines: string[] = [
      `  // ${cluster.stepName}: ${cluster.method} ${cluster.parameterizedPath}`,
      `  {`,
      `    const res = await fetch(\`\${BASE_URL}${cluster.parameterizedPath}\`, {`,
      `      method: ${JSON.stringify(cluster.method)},`,
      `      headers: {`,
      `        'Content-Type': ${JSON.stringify(isFormUrlEncoded ? 'application/x-www-form-urlencoded' : 'application/json')},`,
      `        ...(state.cookieHeader ? { Cookie: state.cookieHeader } : {}),`,
      `        ...(state.bearerToken ? { Authorization: \`Bearer \${state.bearerToken}\` } : {}),`,
      `      },`,
      ...(bodyExpr
        ? [
            isFormUrlEncoded
              ? `      body: new URLSearchParams(Object.entries(${bodyExpr}).map(([k, v]) => [k, String(v ?? '')])).toString(),`
              : `      body: JSON.stringify(${bodyExpr}),`,
          ]
        : []),
      `    });`,
      `    const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];`,
      `    if (setCookies.length > 0) {`,
      `      const pairs = setCookies.map((c) => c.split(';')[0]?.trim()).filter(Boolean);`,
      `      state.cookieHeader = [state.cookieHeader, ...pairs].filter(Boolean).join('; ');`,
      `    }`,
    ];

    if (cluster.role === 'csrf_handshake') {
      lines.push(`    const html = await res.text();`);
      lines.push(
        `    const metaMatch = html.match(/<meta[^>]*name=["']csrf-token["'][^>]*content=["']([^"']+)["']/i);`,
      );
      lines.push(
        `    const inputMatch = html.match(/<input[^>]*name=["'](?:_token|csrf_token)["'][^>]*value=["']([^"']+)["']/i);`,
      );
      lines.push(`    if (metaMatch?.[1]) state.csrfToken = metaMatch[1];`);
      lines.push(`    else if (inputMatch?.[1]) state.csrfToken = inputMatch[1];`);
    } else {
      lines.push(`    const text = await res.text();`);
      lines.push(`    let json: Record<string, unknown> = {};`);
      lines.push(`    try { json = JSON.parse(text) as Record<string, unknown>; } catch {}`);
      for (const edge of outgoing) {
        if (edge.sourceLocation === 'response_json') {
          const accessor = edge.sourcePath
            .replace(/^\$\.?/, '')
            .split('.')
            .filter(Boolean)
            .map((k) => `?.['${k.replace(/\[\d+\]$/, '')}']`)
            .join('');
          if (edge.tokenKind === 'jwt' || edge.tokenKind === 'oauth_token') {
            lines.push(`    const tok = (json as any)${accessor};`);
            lines.push(`    if (typeof tok === 'string') state.bearerToken = tok;`);
          } else {
            lines.push(`    const v_${edge.extractedVarName} = (json as any)${accessor};`);
            lines.push(
              `    if (v_${edge.extractedVarName} !== undefined) state.vars['${edge.extractedVarName}'] = String(v_${edge.extractedVarName});`,
            );
          }
        }
      }
    }

    lines.push(`  }`);
    steps.push(lines.join('\n'));
  }

  return steps.join('\n\n');
}

export function emitMcpServerBundle(
  pipeline: HarPipelineResult,
  graph: DependencyGraph,
  spec: InferredApiSpec,
): McpServerBundle {
  const primaryHost = (() => {
    try {
      return new URL(pipeline.primaryOrigin || 'https://portal.example.com').hostname;
    } catch {
      return 'portal.example.com';
    }
  })();

  const packageName = sanitizePkgName(pipeline.config.name || primaryHost);
  const envVars = Array.from(new Set(pipeline.secrets.map((s) => s.envVarName))).sort();

  const packageJson = JSON.stringify(
    {
      name: packageName,
      version: '0.1.0',
      private: true,
      type: 'module',
      scripts: {
        start: 'tsx server.ts',
        build: 'tsc --noEmit',
        test: 'vitest run',
      },
      dependencies: {
        '@modelcontextprotocol/sdk': '^1.12.0',
        zod: '^3.24.1',
      },
      devDependencies: {
        '@types/node': '^22.10.2',
        tsx: '^4.19.2',
        typescript: '^5.7.2',
        vitest: '^3.0.4',
      },
    },
    null,
    2,
  );

  const tsconfigJson = JSON.stringify(
    {
      compilerOptions: {
        target: 'ES2022',
        module: 'NodeNext',
        moduleResolution: 'NodeNext',
        strict: true,
        esModuleInterop: true,
        skipLibCheck: true,
      },
      include: ['server.ts', 'schemas.ts', 'server.test.ts'],
    },
    null,
    2,
  );

  const envExampleLines = [
    `# Generated by har2flow for ${primaryHost}`,
    `HAR2FLOW_BASE_URL=${pipeline.primaryOrigin || 'https://portal.example.com'}`,
    ...envVars.map((v) => `${renderEnvKey(v)}=`),
    ``,
  ];

  const authClusters = graph.clusters.filter((c) => c.role === 'auth_root');
  const csrfClusters = graph.clusters.filter((c) => c.role === 'csrf_handshake');
  const operationalClusters = graph.clusters.filter(
    (c) => c.role === 'read_query' || c.role === 'state_mutation',
  );

  const toolNames: string[] = [];
  const toolBlocks: string[] = [];

  for (const cluster of operationalClusters) {
    const toolName = toSnakeToolName(cluster.operationId);
    toolNames.push(toolName);
    const pascalOp = toPascal(cluster.operationId);
    const isMutation = cluster.role === 'state_mutation';
    const hasInput =
      cluster.pathParams.length > 0 ||
      cluster.queryParamKeys.length > 0 ||
      cluster.entries.some((e) => e.requestBody !== null);

    let pathBuilder = cluster.parameterizedPath;
    for (const pp of cluster.pathParams) {
      pathBuilder = pathBuilder.replace(
        `{${pp.name}}`,
        `\${encodeURIComponent(String(input.${pp.name}))}`,
      );
    }

    const usesCsrf = graph.edges.some(
      (e) => e.targetClusterId === cluster.id && e.tokenKind === 'csrf',
    );
    const usesBearer =
      cluster.entries.some((e) =>
        Object.keys(e.requestHeaders).some((k) => k.toLowerCase() === 'authorization'),
      ) || graph.edges.some((e) => e.targetClusterId === cluster.id && (e.tokenKind === 'jwt' || e.tokenKind === 'oauth_token'));

    const hasBody = cluster.entries.some((e) => e.requestBody !== null);
    const isFormUrlEncoded = cluster.requestBodyEncoding === 'form-urlencoded';
    const hasQuery = cluster.queryParamKeys.length > 0;

    // Build enriched description citing upstream data dependencies
    const upstreamHints = graph.edges
      .filter(
        (e) =>
          e.targetClusterId === cluster.id &&
          (e.tokenKind === 'entity_id' || e.tokenKind === 'cursor'),
      )
      .map((e) => {
        const srcCluster = graph.clusters.find((c) => c.id === e.sourceClusterId);
        const srcTool = srcCluster ? toSnakeToolName(srcCluster.operationId) : e.sourceStepName;
        return `${e.targetKey} from ${srcTool}`;
      });
    const uniqueHints = Array.from(new Set(upstreamHints));
    const descriptionText =
      uniqueHints.length > 0
        ? `${cluster.method} ${cluster.parameterizedPath} (${cluster.role}). Upstream inputs: ${uniqueHints.join(', ')}.`
        : `${cluster.method} ${cluster.parameterizedPath} (${cluster.role})`;

    const queryCode = hasQuery
      ? `
    const qs = new URLSearchParams();
    for (const key of ${JSON.stringify(cluster.queryParamKeys)}) {
      const val = (input as Record<string, unknown>)[key];
      if (val !== undefined && val !== null) qs.set(key, String(val));
    }
    const querySuffix = qs.toString() ? \`?\${qs.toString()}\` : '';`
      : `    const querySuffix = '';`;

    const inputSchemaExpr = isMutation
      ? hasInput
        ? `${pascalOp}InputSchema.extend({ dryRun: z.boolean().default(true).describe('Preview mutation without executing unless false') }).shape`
        : `{ dryRun: z.boolean().default(true).describe('Preview mutation without executing unless false') }`
      : hasInput
        ? `${pascalOp}InputSchema.shape`
        : `{}`;

    const dryRunGuard = isMutation
      ? `
    if (input.dryRun !== false) {
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            dryRun: true,
            method: ${JSON.stringify(cluster.method)},
            url: targetUrl,
            body: ${hasBody ? '(input as Record<string, unknown>).body ?? null' : 'null'},
            note: 'Pass dryRun: false to execute this mutating operation.',
          }, null, 2),
        }],
      };
    }`
      : '';

    const bodyInitLine = hasBody
      ? isFormUrlEncoded
        ? `body: new URLSearchParams(Object.entries(((input as Record<string, unknown>).body ?? {}) as Record<string, unknown>).map(([k, v]) => [k, String(v ?? '')])).toString(),`
        : `body: JSON.stringify((input as Record<string, unknown>).body ?? {}),`
      : '';

    toolBlocks.push(`
server.tool(
  ${JSON.stringify(toolName)},
  ${JSON.stringify(descriptionText)},
  ${inputSchemaExpr},
  {
    readOnlyHint: ${!isMutation},
    destructiveHint: ${cluster.method === 'DELETE'},
    idempotentHint: ${cluster.method === 'GET' || cluster.method === 'PUT'},
  },
  async (input) => {
    await ensureAuthenticated();
${queryCode}
    const targetUrl = \`\${BASE_URL}${pathBuilder}\${querySuffix}\`;
${dryRunGuard}
    const buildHeaders = (): Record<string, string> => ({
      'Accept': 'application/json',
      ...(state.cookieHeader ? { 'Cookie': state.cookieHeader } : {}),
      ${usesBearer ? `...(state.bearerToken ? { 'Authorization': \`Bearer \${state.bearerToken}\` } : {}),` : ''}
      ${usesCsrf ? `...(state.csrfToken ? { 'x-csrf-token': state.csrfToken } : {}),` : ''}
      ${hasBody ? `'Content-Type': ${JSON.stringify(isFormUrlEncoded ? 'application/x-www-form-urlencoded' : 'application/json')},` : ''}
    });

    let response = await fetch(targetUrl, {
      method: ${JSON.stringify(cluster.method)},
      headers: buildHeaders(),
      ${bodyInitLine}
    });
    if (response.status === 401) {
      await ensureAuthenticated(true);
      response = await fetch(targetUrl, {
        method: ${JSON.stringify(cluster.method)},
        headers: buildHeaders(),
        ${bodyInitLine}
      });
    }
    const text = await response.text();
    return {
      content: [{
        type: 'text',
        text: JSON.stringify({ status: response.status, ok: response.ok, data: safeJson(text) }, null, 2),
      }],
    };
  },
);`);
  }

  const bootstrapBody = renderAuthBootstrapCode(authClusters, csrfClusters, graph.edges);

  const serverTs = `import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import {
${operationalClusters
  .filter(
    (c) =>
      c.pathParams.length > 0 ||
      c.queryParamKeys.length > 0 ||
      c.entries.some((e) => e.requestBody !== null),
  )
  .map((c) => `  ${toPascal(c.operationId)}InputSchema,`)
  .join('\n')}
} from './schemas.js';

const BASE_URL = (process.env.HAR2FLOW_BASE_URL || ${JSON.stringify(pipeline.primaryOrigin || 'https://portal.example.com')}).replace(/\\/+$/, '');

interface SessionState {
  initialized: boolean;
  bearerToken: string;
  cookieHeader: string;
  csrfToken: string;
  vars: Record<string, string>;
}

const state: SessionState = {
  initialized: false,
  bearerToken: process.env.HAR2FLOW_BEARER_TOKEN || '',
  cookieHeader: '',
  csrfToken: process.env.HAR2FLOW_CSRF_TOKEN || '',
  vars: {},
};

function safeJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

async function ensureAuthenticated(force = false): Promise<void> {
  if (state.initialized && !force) return;
${bootstrapBody || '  // No auth handshake steps detected in captured HAR'}
  state.initialized = true;
}

const server = new McpServer({
  name: ${JSON.stringify(packageName)},
  version: '0.1.0',
});

server.tool(
  'refresh_portal_session',
  'Re-run the captured authentication and CSRF handshake chain to refresh session credentials.',
  {},
  { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  async () => {
    await ensureAuthenticated(true);
    return {
      content: [{
        type: 'text',
        text: JSON.stringify({
          authenticated: state.initialized,
          hasBearerToken: Boolean(state.bearerToken),
          hasCookies: Boolean(state.cookieHeader),
          hasCsrfToken: Boolean(state.csrfToken),
        }, null, 2),
      }],
    };
  },
);
${toolBlocks.join('\n')}

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('MCP server startup error:', err);
  process.exit(1);
});
`;

  const schemaImports = operationalClusters.map((c) => `${toPascal(c.operationId)}InputSchema`);
  const serverTestTs = `import { describe, expect, it } from 'vitest';
import * as schemas from './schemas.js';

describe('${packageName} schema smoke suite', () => {
  it('exports valid Zod schemas for all operational endpoints', () => {
    const expected = ${JSON.stringify(schemaImports)};
    for (const key of expected) {
      const schema = (schemas as Record<string, { safeParse?: unknown }>)[key];
      expect(schema).toBeDefined();
      expect(typeof schema?.safeParse).toBe('function');
    }
  });
});
`;

  const envMap: Record<string, string> = {
    HAR2FLOW_BASE_URL: pipeline.primaryOrigin || 'https://portal.example.com',
  };
  for (const v of envVars) {
    envMap[renderEnvKey(v)] = `<set-${renderEnvKey(v).toLowerCase()}>`;
  }

  const claudeMcpConfigJson = JSON.stringify(
    {
      mcpServers: {
        [packageName]: {
          command: 'npx',
          args: ['tsx', `./${packageName}/server.ts`],
          env: envMap,
        },
      },
    },
    null,
    2,
  );

  return {
    packageName,
    files: {
      'package.json': packageJson,
      'tsconfig.json': tsconfigJson,
      '.env.example': envExampleLines.join('\n'),
      'schemas.ts': spec.zodFileContent,
      'server.ts': serverTs,
      'server.test.ts': serverTestTs,
    },
    toolNames: ['refresh_portal_session', ...toolNames],
    claudeMcpConfigJson,
  };
}
