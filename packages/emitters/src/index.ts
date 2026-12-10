import {
  solveDependencyGraph,
  type DependencyGraph,
  type GraphOverrides,
} from '@har2flow/chain-solver';
import {
  parseAndSanitizeHar,
  type HarArchive,
  type HarFilterConfig,
  type HarPipelineResult,
} from '@har2flow/har-core';
import { inferApiSchemas, type InferredApiSpec } from '@har2flow/schema-inferrer';
import { emitCurlReplayScript } from './curl-emitter.js';
import { emitMcpServerBundle } from './mcp-emitter.js';
import { emitN8nWorkflow } from './n8n-emitter.js';
import type { McpServerBundle, N8nWorkflow, SecurityAuditReport } from './types.js';
import { runSecurityAndStructureAudit } from './validator.js';

export * from './types.js';
export * from './n8n-emitter.js';
export * from './mcp-emitter.js';
export * from './curl-emitter.js';
export * from './validator.js';

export interface CompiledHarProject {
  pipeline: HarPipelineResult;
  graph: DependencyGraph;
  spec: InferredApiSpec;
  n8nWorkflow: N8nWorkflow;
  n8nJson: string;
  mcpBundle: McpServerBundle;
  curlReplayScript: string;
  securityAudit: SecurityAuditReport;
}

export function compileHarProject(
  input: string | HarArchive,
  config?: Partial<HarFilterConfig>,
  overrides?: GraphOverrides,
): CompiledHarProject {
  const pipeline = parseAndSanitizeHar(input, config);
  const graph = solveDependencyGraph(pipeline, overrides);
  const spec = inferApiSchemas(pipeline, graph);
  const n8nWorkflow = emitN8nWorkflow(pipeline, graph);
  const n8nJson = JSON.stringify(n8nWorkflow, null, 2);
  const mcpBundle = emitMcpServerBundle(pipeline, graph, spec);
  const curlReplayScript = emitCurlReplayScript(pipeline, graph);
  const securityAudit = runSecurityAndStructureAudit({
    n8nWorkflow,
    mcpBundle,
    openApiYaml: spec.openApiYaml,
  });

  return {
    pipeline,
    graph,
    spec,
    n8nWorkflow,
    n8nJson,
    mcpBundle,
    curlReplayScript,
    securityAudit,
  };
}
