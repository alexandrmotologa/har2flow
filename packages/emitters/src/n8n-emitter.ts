import type { DependencyEdge, DependencyGraph, EndpointCluster } from '@har2flow/chain-solver';
import type { HarPipelineResult } from '@har2flow/har-core';
import type { N8nConnectionTarget, N8nNode, N8nWorkflow } from './types.js';

const SKIP_AUTO_HEADERS = new Set([
  'host',
  'content-length',
  'connection',
  'accept-encoding',
  'user-agent',
  'origin',
  'referer',
  'sec-ch-ua',
  'sec-ch-ua-mobile',
  'sec-ch-ua-platform',
  'sec-fetch-site',
  'sec-fetch-mode',
  'sec-fetch-dest',
]);

function setNestedObjectValue(
  target: Record<string, unknown>,
  jsonPath: string,
  value: unknown,
): void {
  const clean = jsonPath.replace(/^\$\.?/, '');
  if (!clean) return;
  const parts = clean.split('.').filter(Boolean);
  let cursor: Record<string, unknown> = target;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const key = parts[i]!.replace(/\[\d+\]$/, '');
    const next = cursor[key];
    if (!next || typeof next !== 'object' || Array.isArray(next)) {
      cursor[key] = {};
    }
    cursor = cursor[key] as Record<string, unknown>;
  }
  const lastKey = parts[parts.length - 1]!.replace(/\[\d+\]$/, '');
  cursor[lastKey] = value;
}

function buildCookieHeaderExpression(
  cluster: EndpointCluster,
  incomingEdges: DependencyEdge[],
): string | null {
  const sample = cluster.entries[0]!;
  const cookieEntries = Object.entries(sample.requestCookies);
  if (cookieEntries.length === 0) return null;

  const pairs = cookieEntries.map(([cookieName, maskedVal]) => {
    const edge = incomingEdges.find(
      (e) => e.targetLocation === 'request_cookie' && e.targetKey === cookieName,
    );
    if (edge) {
      return `${cookieName}=${edge.n8nExpression}`;
    }
    return `${cookieName}=${maskedVal}`;
  });
  return `=${pairs.join('; ')}`;
}

function buildExtractExpression(edge: DependencyEdge): string {
  if (edge.sourceLocation === 'set_cookie') {
    const safeName = edge.sourceKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return `={{ (Array.isArray($json.headers?.['set-cookie']) ? $json.headers['set-cookie'].join(';') : String($json.headers?.['set-cookie'] || '')).match(/${safeName}=([^;]+)/)?.[1] || $env.HAR2FLOW_COOKIE_${edge.sourceKey.toUpperCase().replace(/[^A-Z0-9]/g, '_')} || '' }}`;
  }
  if (edge.sourceLocation === 'html_meta') {
    const safeName = edge.sourceKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return `={{ String($json.data || $json.body || '').match(/<meta[^>]*name=["']${safeName}["'][^>]*content=["']([^"']+)["']/i)?.[1] || $env.HAR2FLOW_CSRF_TOKEN || '' }}`;
  }
  if (edge.sourceLocation === 'html_input') {
    const safeName = edge.sourceKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return `={{ String($json.data || $json.body || '').match(/<input[^>]*name=["']${safeName}["'][^>]*value=["']([^"']+)["']/i)?.[1] || $env.HAR2FLOW_CSRF_TOKEN || '' }}`;
  }
  const headerLower = edge.sourceKey.toLowerCase();
  return `={{ $json.headers?.['${headerLower}'] || '' }}`;
}

function addConnection(
  connections: Record<string, { main: N8nConnectionTarget[][] }>,
  fromName: string,
  toName: string,
  outputIndex = 0,
): void {
  const existing = connections[fromName] ?? { main: [] };
  while (existing.main.length <= outputIndex) {
    existing.main.push([]);
  }
  existing.main[outputIndex]!.push({
    node: toName,
    type: 'main',
    index: 0,
  });
  connections[fromName] = existing;
}

export function emitN8nWorkflow(
  pipeline: HarPipelineResult,
  graph: DependencyGraph,
): N8nWorkflow {
  const nodes: N8nNode[] = [];
  const connections: Record<string, { main: N8nConnectionTarget[][] }> = {};

  const primaryHost = (() => {
    try {
      return new URL(pipeline.primaryOrigin || 'https://portal.example.com').hostname;
    } catch {
      return 'portal.example.com';
    }
  })();

  const workflowName = pipeline.config.name || `har2flow - ${primaryHost}`;

  nodes.push({
    id: 'trigger_manual',
    name: 'Manual Trigger',
    type: 'n8n-nodes-base.manualTrigger',
    typeVersion: 1,
    position: [120, 320],
    parameters: {},
  });

  const envVars = Array.from(new Set(pipeline.secrets.map((s) => s.envVarName))).sort();
  const stickyContent = [
    `## har2flow Reverse-Engineered Workflow (${primaryHost})`,
    `- Noise compression: ${pipeline.stats.rawCount} raw -> ${pipeline.stats.retainedCount} API entries (${pipeline.stats.compressionRatio}% stripped)`,
    `- Clustered endpoints: ${graph.clusters.length}`,
    `- Dependency edges wired: ${graph.edges.length}`,
    `- Required env vars: ${envVars.length > 0 ? envVars.join(', ') : 'None'}`,
  ].join('\n');

  nodes.push({
    id: 'sticky_overview',
    name: 'Workflow Architecture Note',
    type: 'n8n-nodes-base.stickyNote',
    typeVersion: 1,
    position: [120, 80],
    parameters: {
      content: stickyContent,
      height: 190,
      width: 520,
      color: 5,
    },
  });

  const edgesTargetingCluster = new Map<string, DependencyEdge[]>();
  const edgesSourcedFromCluster = new Map<string, DependencyEdge[]>();
  for (const edge of graph.edges) {
    const tList = edgesTargetingCluster.get(edge.targetClusterId) ?? [];
    tList.push(edge);
    edgesTargetingCluster.set(edge.targetClusterId, tList);

    const sList = edgesSourcedFromCluster.get(edge.sourceClusterId) ?? [];
    sList.push(edge);
    edgesSourcedFromCluster.set(edge.sourceClusterId, sList);
  }

  let prevNodeName = 'Manual Trigger';
  let xPos = 400;
  const errorBranchSources: string[] = [];

  graph.clusters.forEach((cluster, idx) => {
    const sample = cluster.entries[0]!;
    const incoming = edgesTargetingCluster.get(cluster.id) ?? [];
    const outgoingNonJson = (edgesSourcedFromCluster.get(cluster.id) ?? []).filter(
      (e) => e.sourceLocation !== 'response_json',
    );

    // Build parameterized URL wiring path edges if available
    let urlPath = cluster.parameterizedPath;
    for (const pp of cluster.pathParams) {
      const pathEdge = incoming.find(
        (e) => e.targetLocation === 'request_path' && e.targetPath === `path[${pp.segmentIndex}]`,
      );
      const placeholder = `{${pp.name}}`;
      if (pathEdge) {
        urlPath = urlPath.replace(placeholder, pathEdge.n8nExpression.replace(/^=/, ''));
      } else {
        const sampleVal = pp.observedValues[0] ?? pp.name;
        urlPath = urlPath.replace(placeholder, `{{ $json.${pp.name} || '${sampleVal}' }}`);
      }
    }
    const rawUrl = `${cluster.origin}${urlPath}`;
    const urlExpr = rawUrl.includes('{{') ? `=${rawUrl}` : rawUrl;

    // Query params
    const queryParameters: Array<{ name: string; value: string }> = [];
    for (const qKey of cluster.queryParamKeys) {
      const qEdge = incoming.find(
        (e) => e.targetLocation === 'request_query' && e.targetKey === qKey,
      );
      const sampleVal = sample.queryParams[qKey] ?? '';
      queryParameters.push({
        name: qKey,
        value: qEdge ? qEdge.n8nExpression : sampleVal,
      });
    }

    // Headers
    const headerParameters: Array<{ name: string; value: string }> = [];
    const cookieHeaderExpr = buildCookieHeaderExpression(cluster, incoming);
    if (cookieHeaderExpr) {
      headerParameters.push({ name: 'Cookie', value: cookieHeaderExpr });
    }

    for (const [hName, hVal] of Object.entries(sample.requestHeaders)) {
      const hLower = hName.toLowerCase();
      if (hLower === 'cookie' || SKIP_AUTO_HEADERS.has(hLower)) continue;
      const hEdge = incoming.find(
        (e) => e.targetLocation === 'request_header' && e.targetKey.toLowerCase() === hLower,
      );
      if (hEdge) {
        const wiredVal =
          hLower === 'authorization' && hVal.toLowerCase().startsWith('bearer ')
            ? `=Bearer ${hEdge.n8nExpression.replace(/^=/, '')}`
            : hEdge.n8nExpression;
        headerParameters.push({ name: hName, value: wiredVal });
      } else {
        headerParameters.push({
          name: hName,
          value: hVal.includes('{{$env.') ? `=${hVal}` : hVal,
        });
      }
    }

    // Body (JSON vs form-urlencoded vs multipart)
    let jsonBodyObj: Record<string, unknown> | null = null;
    let formBodyParams: Array<{ name: string; value: string }> | null = null;

    if (sample.requestBody && typeof sample.requestBody === 'object' && !Array.isArray(sample.requestBody)) {
      const cloned = structuredClone(sample.requestBody as Record<string, unknown>);
      for (const bEdge of incoming) {
        if (bEdge.targetLocation === 'request_body') {
          setNestedObjectValue(cloned, bEdge.targetPath, bEdge.n8nExpression);
        }
      }
      if (
        cluster.requestBodyEncoding === 'form-urlencoded' ||
        cluster.requestBodyEncoding === 'multipart'
      ) {
        formBodyParams = Object.entries(cloned).map(([k, v]) => ({
          name: k,
          value: typeof v === 'string' ? v : JSON.stringify(v),
        }));
      } else {
        jsonBodyObj = cloned;
      }
    }

    const needsFullResponse = outgoingNonJson.length > 0;
    const paginationOptions =
      cluster.isPaginationEndpoint && cluster.paginationParam && cluster.paginationResponsePath
        ? {
            pagination: {
              paginationMode: 'updateAParameterInEachRequest',
              parameters: {
                parameters: [
                  {
                    type: 'qs',
                    name: cluster.paginationParam,
                    value: `={{ $response.body${cluster.paginationResponsePath.startsWith('$.') ? '.' + cluster.paginationResponsePath.slice(2) : ''} }}`,
                  },
                ],
              },
              paginationCompleteWhen: 'responseIsEmpty',
            },
          }
        : {};

    const bodyParamsConfig =
      formBodyParams !== null
        ? {
            sendBody: true,
            contentType:
              cluster.requestBodyEncoding === 'multipart'
                ? 'multipart-form-data'
                : 'form-urlencoded',
            specifyBody: 'keypair',
            bodyParameters: { parameters: formBodyParams },
          }
        : jsonBodyObj !== null
          ? {
              sendBody: true,
              specifyBody: 'json',
              jsonBody: `=${JSON.stringify(jsonBodyObj, null, 2)}`,
            }
          : {
              sendBody: false,
            };

    const httpParams: Record<string, unknown> = {
      method: cluster.method,
      url: urlExpr,
      authentication: 'none',
      sendQuery: queryParameters.length > 0,
      ...(queryParameters.length > 0 ? { queryParameters: { parameters: queryParameters } } : {}),
      sendHeaders: headerParameters.length > 0,
      ...(headerParameters.length > 0 ? { headerParameters: { parameters: headerParameters } } : {}),
      ...bodyParamsConfig,
      options: {
        ...(needsFullResponse ? { response: { response: { fullResponse: true } } } : {}),
        ...paginationOptions,
      },
    };

    const isMutation = cluster.role === 'state_mutation';
    const httpNode: N8nNode = {
      id: `http_${idx + 1}`,
      name: cluster.stepName,
      type: 'n8n-nodes-base.httpRequest',
      typeVersion: 4.2,
      position: [xPos, 320],
      parameters: httpParams,
      ...(isMutation ? { onError: 'continueErrorOutput' as const } : {}),
    };
    nodes.push(httpNode);
    addConnection(connections, prevNodeName, cluster.stepName, 0);
    prevNodeName = cluster.stepName;
    if (isMutation) errorBranchSources.push(cluster.stepName);
    xPos += 280;

    // Insert Set extraction node if downstream steps depend on cookies/headers/HTML CSRF from this node
    if (outgoingNonJson.length > 0) {
      const uniqueExtracts = new Map<string, DependencyEdge>();
      for (const e of outgoingNonJson) {
        if (!uniqueExtracts.has(e.extractedVarName)) {
          uniqueExtracts.set(e.extractedVarName, e);
        }
      }

      const assignments = Array.from(uniqueExtracts.values()).map((e, aIdx) => ({
        id: `assign_${idx + 1}_${aIdx + 1}`,
        name: e.extractedVarName,
        value: buildExtractExpression(e),
        type: 'string',
      }));

      const extractName = `${cluster.stepName}_Extract`;
      nodes.push({
        id: `extract_${idx + 1}`,
        name: extractName,
        type: 'n8n-nodes-base.set',
        typeVersion: 3.4,
        position: [xPos, 320],
        parameters: {
          assignments: { assignments },
          includeOtherFields: true,
          options: {},
        },
      });
      addConnection(connections, prevNodeName, extractName, 0);
      prevNodeName = extractName;
      xPos += 260;
    }
  });

  if (errorBranchSources.length > 0) {
    const errorNodeName = 'Mutation_Error_Handler';
    nodes.push({
      id: 'error_handler',
      name: errorNodeName,
      type: 'n8n-nodes-base.noOp',
      typeVersion: 1,
      position: [xPos, 520],
      parameters: {},
    });
    for (const src of errorBranchSources) {
      addConnection(connections, src, errorNodeName, 1);
    }
  }

  return {
    name: workflowName,
    nodes,
    connections,
    active: false,
    settings: {
      executionOrder: 'v1',
    },
    pinData: {},
    meta: {
      templateCredsSetupCompleted: false,
      generatedBy: 'har2flow/0.1.0',
    },
  };
}
