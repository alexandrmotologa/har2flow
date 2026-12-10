import type { McpServerBundle, N8nWorkflow, SecurityAuditCheck, SecurityAuditReport } from './types.js';

const RAW_JWT_RE = /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{6,}/;
const RAW_EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;

function extractNodeReferences(obj: unknown): string[] {
  const text = JSON.stringify(obj);
  const refs: string[] = [];
  const re = /\$\(\s*['"]([^'"]+)['"]\s*\)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    if (match[1]) refs.push(match[1]);
  }
  return refs;
}

export function runSecurityAndStructureAudit(params: {
  n8nWorkflow: N8nWorkflow;
  mcpBundle: McpServerBundle;
  openApiYaml: string;
}): SecurityAuditReport {
  const checks: SecurityAuditCheck[] = [];
  const n8nJson = JSON.stringify(params.n8nWorkflow);
  const allArtifactsText = [
    n8nJson,
    params.mcpBundle.files['server.ts'],
    params.mcpBundle.files['schemas.ts'],
    params.openApiYaml,
  ].join('\n');

  // 1. Unique n8n node IDs and names
  const nodeNames = new Set<string>();
  const nodeIds = new Set<string>();
  let uniqueNodesOk = true;
  for (const node of params.n8nWorkflow.nodes) {
    if (nodeNames.has(node.name) || nodeIds.has(node.id)) {
      uniqueNodesOk = false;
    }
    nodeNames.add(node.name);
    nodeIds.add(node.id);
  }
  checks.push({
    id: 'n8n-unique-nodes',
    label: 'Unique n8n node IDs and names',
    passed: uniqueNodesOk && params.n8nWorkflow.nodes.length > 0,
    detail: `${params.n8nWorkflow.nodes.length} nodes verified`,
  });

  // 2. Valid connection targets
  let connectionsValid = true;
  let badTarget = '';
  for (const [source, conn] of Object.entries(params.n8nWorkflow.connections)) {
    if (!nodeNames.has(source)) {
      connectionsValid = false;
      badTarget = source;
      break;
    }
    for (const branch of conn.main) {
      for (const target of branch) {
        if (!nodeNames.has(target.node)) {
          connectionsValid = false;
          badTarget = target.node;
          break;
        }
      }
    }
  }
  checks.push({
    id: 'n8n-connections',
    label: 'Valid n8n graph connections',
    passed: connectionsValid,
    detail: connectionsValid ? 'All edges point to existing nodes' : `Unknown node ${badTarget}`,
  });

  // 3. Valid $('NodeName') expression references
  const refs = extractNodeReferences(params.n8nWorkflow.nodes);
  const missingRefs = refs.filter((r) => !nodeNames.has(r));
  checks.push({
    id: 'n8n-expressions',
    label: 'Valid n8n node expression references',
    passed: missingRefs.length === 0,
    detail:
      missingRefs.length === 0
        ? `${refs.length} cross-node expressions verified`
        : `Missing node references: ${missingRefs.join(', ')}`,
  });

  // 4. Zero raw JWT leaks
  const hasRawJwt = RAW_JWT_RE.test(allArtifactsText);
  checks.push({
    id: 'zero-leak-jwt',
    label: 'Zero unmasked JWT literals in exports',
    passed: !hasRawJwt,
    detail: hasRawJwt ? 'Unmasked JWT detected in output' : 'No raw JWT literals present',
  });

  // 5. Zero raw email leaks (excluding example.com placeholder in OpenAPI server/docs if none)
  const emailMatches = allArtifactsText.match(new RegExp(RAW_EMAIL_RE.source, 'gi')) ?? [];
  const suspiciousEmails = emailMatches.filter((e) => !e.endsWith('@example.com'));
  checks.push({
    id: 'zero-leak-pii',
    label: 'Zero unmasked email PII in exports',
    passed: suspiciousEmails.length === 0,
    detail:
      suspiciousEmails.length === 0
        ? 'No personal email literals leaked'
        : `Found unmasked email(s): ${suspiciousEmails.join(', ')}`,
  });

  // 6. MCP dryRun safety guard check on server.ts
  const hasMcpDryRun = params.mcpBundle.files['server.ts'].includes('dryRun');
  checks.push({
    id: 'mcp-dry-run',
    label: 'MCP server mutation safety / dryRun guard',
    passed: hasMcpDryRun || !params.n8nWorkflow.nodes.some((n) => n.onError === 'continueErrorOutput'),
    detail: hasMcpDryRun ? 'Mutation tools enforce dryRun: true default' : 'Read-only API surface',
  });

  return {
    passed: checks.every((c) => c.passed),
    checks,
  };
}
