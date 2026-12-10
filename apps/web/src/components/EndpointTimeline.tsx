'use client';

import type {
  DependencyGraph,
  EndpointCluster,
  GraphOverrides,
} from '@har2flow/chain-solver';
import type { EndpointSchemaBundle } from '@har2flow/schema-inferrer';
import { GitBranch, RotateCcw } from 'lucide-react';
import { useState } from 'react';

interface EndpointTimelineProps {
  graph: DependencyGraph;
  endpoints: EndpointSchemaBundle[];
  overrides: GraphOverrides;
  selectedClusterId: string;
  onSelectCluster: (clusterId: string) => void;
  onUpdateOverrides: (next: GraphOverrides) => void;
}

const ROLE_LABELS: Record<EndpointCluster['role'], string> = {
  auth_root: 'Auth Root',
  csrf_handshake: 'CSRF Handshake',
  read_query: 'Read Query',
  state_mutation: 'State Mutation',
};

type InspectorTab = 'schema' | 'request' | 'response';

export function EndpointTimeline({
  graph,
  endpoints,
  overrides,
  selectedClusterId,
  onSelectCluster,
  onUpdateOverrides,
}: EndpointTimelineProps) {
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('schema');
  const [searchQuery, setSearchQuery] = useState('');

  const allClusters = graph.allClusters;
  const excludedSet = new Set(overrides.excludedClusterIds ?? []);
  const activeCluster =
    allClusters.find((c) => c.id === selectedClusterId) ?? allClusters[0] ?? null;
  const activeSchema = endpoints.find((e) => e.clusterId === activeCluster?.id) ?? null;

  const filteredClusters = searchQuery.trim()
    ? allClusters.filter(
        (c) =>
          c.parameterizedPath.toLowerCase().includes(searchQuery.toLowerCase()) ||
          c.method.toLowerCase().includes(searchQuery.toLowerCase()) ||
          c.stepName.toLowerCase().includes(searchQuery.toLowerCase()),
      )
    : allClusters;

  const toggleClusterIncluded = (clusterId: string, included: boolean) => {
    const nextExcluded = new Set(overrides.excludedClusterIds ?? []);
    if (included) {
      nextExcluded.delete(clusterId);
    } else {
      nextExcluded.add(clusterId);
    }
    onUpdateOverrides({
      ...overrides,
      excludedClusterIds: Array.from(nextExcluded),
    });
  };

  const toggleMinimalChain = (clusterId: string) => {
    onUpdateOverrides({
      ...overrides,
      onlyTargetClusterId:
        overrides.onlyTargetClusterId === clusterId ? undefined : clusterId,
    });
  };

  const updateClusterRename = (
    clusterId: string,
    field: 'stepName' | 'operationId',
    value: string,
  ) => {
    if (field === 'stepName') {
      onUpdateOverrides({
        ...overrides,
        stepNameOverrides: {
          ...(overrides.stepNameOverrides ?? {}),
          [clusterId]: value,
        },
      });
    } else {
      onUpdateOverrides({
        ...overrides,
        operationIdOverrides: {
          ...(overrides.operationIdOverrides ?? {}),
          [clusterId]: value,
        },
      });
    }
  };

  const isMinimalSliceActive = Boolean(overrides.onlyTargetClusterId);

  return (
    <aside className="panel" aria-label="Clustered endpoints">
      <div className="panel-header">
        <h2 className="panel-title">Endpoint Timeline</h2>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {isMinimalSliceActive && (
            <button
              type="button"
              className="btn btn-sm btn-active"
              onClick={() =>
                onUpdateOverrides({ ...overrides, onlyTargetClusterId: undefined })
              }
            >
              <RotateCcw size={12} aria-hidden="true" />
              <span>Full Graph</span>
            </button>
          )}
          <span className="role-pill tabular">
            {graph.clusters.length}/{allClusters.length} active
          </span>
        </div>
      </div>

      <div className="panel-body">
        <div style={{ marginBottom: 10 }}>
          <label htmlFor="endpoint-filter-input" className="stat-label" style={{ display: 'block', marginBottom: 4 }}>
            Filter endpoints
          </label>
          <input
            id="endpoint-filter-input"
            type="text"
            className="text-input"
            style={{ width: '100%' }}
            placeholder="GET, /invoices, Step_1..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        <div className="endpoint-list" role="list" aria-label="Detected API endpoints">
          {filteredClusters.map((cluster, idx) => {
            const isSelected = cluster.id === activeCluster?.id;
            const isExcluded = excludedSet.has(cluster.id);
            const isActiveInSlice = graph.clusters.some((c) => c.id === cluster.id);
            const incomingCount = graph.edges.filter(
              (e) => e.targetClusterId === cluster.id,
            ).length;
            const outgoingCount = graph.edges.filter(
              (e) => e.sourceClusterId === cluster.id,
            ).length;

            return (
              <div
                key={cluster.id}
                role="listitem"
                className={`endpoint-item ${isSelected ? 'is-selected' : ''} ${
                  isExcluded || !isActiveInSlice ? 'is-excluded' : ''
                }`}
              >
                <input
                  type="checkbox"
                  checked={!isExcluded}
                  aria-label={`Include ${cluster.method} ${cluster.parameterizedPath} in export`}
                  style={{ marginTop: 3, accentColor: 'var(--color-accent)', flexShrink: 0 }}
                  onChange={(e) => toggleClusterIncluded(cluster.id, e.target.checked)}
                />
                <button
                  type="button"
                  aria-pressed={isSelected}
                  className="endpoint-select-btn"
                  onClick={() => onSelectCluster(cluster.id)}
                >
                  <div className="endpoint-top">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                      <span
                        className="mono tabular"
                        style={{ fontSize: 11, color: 'var(--color-muted-foreground)' }}
                      >
                        #{idx + 1}
                      </span>
                      <span className={`method-badge method-${cluster.method}`}>
                        {cluster.method}
                      </span>
                    </div>
                    <span className={`role-pill role-${cluster.role}`}>
                      {ROLE_LABELS[cluster.role]}
                    </span>
                  </div>
                  <div className="endpoint-path">{cluster.parameterizedPath}</div>
                  <div className="endpoint-meta tabular">
                    <span>
                      {cluster.entries.length} {cluster.entries.length === 1 ? 'hit' : 'hits'}
                    </span>
                    <span>in: {incomingCount}</span>
                    <span>out: {outgoingCount}</span>
                    {cluster.requestBodyEncoding !== 'none' && (
                      <span>{cluster.requestBodyEncoding}</span>
                    )}
                  </div>
                </button>
              </div>
            );
          })}
        </div>

        {activeCluster && (
          <div
            style={{
              marginTop: 12,
              paddingTop: 12,
              borderTop: '1px solid var(--color-border)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <h3 className="panel-title">Endpoint Inspector</h3>
              <button
                type="button"
                className={`btn btn-sm ${
                  overrides.onlyTargetClusterId === activeCluster.id ? 'btn-active' : ''
                }`}
                onClick={() => toggleMinimalChain(activeCluster.id)}
              >
                <GitBranch size={13} aria-hidden="true" />
                <span>
                  {overrides.onlyTargetClusterId === activeCluster.id
                    ? 'Showing Minimal Chain'
                    : 'Extract Minimal Chain'}
                </span>
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label htmlFor="rename-step-input" className="stat-label">
                  n8n Step Name
                </label>
                <input
                  id="rename-step-input"
                  type="text"
                  className="text-input mono"
                  style={{ minWidth: 0, width: '100%' }}
                  value={overrides.stepNameOverrides?.[activeCluster.id] ?? activeCluster.stepName}
                  onChange={(e) =>
                    updateClusterRename(activeCluster.id, 'stepName', e.target.value)
                  }
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label htmlFor="rename-op-input" className="stat-label">
                  MCP / OpenAPI Operation ID
                </label>
                <input
                  id="rename-op-input"
                  type="text"
                  className="text-input mono"
                  style={{ minWidth: 0, width: '100%' }}
                  value={
                    overrides.operationIdOverrides?.[activeCluster.id] ??
                    activeCluster.operationId
                  }
                  onChange={(e) =>
                    updateClusterRename(activeCluster.id, 'operationId', e.target.value)
                  }
                />
              </div>
            </div>

            {activeCluster.pathParams.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {activeCluster.pathParams.map((pp) => (
                  <div
                    key={`${activeCluster.id}-pp-${pp.segmentIndex}`}
                    style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: '1 1 140px' }}
                  >
                    <label
                      htmlFor={`rename-param-${pp.segmentIndex}`}
                      className="stat-label"
                    >
                      Path Param #{pp.segmentIndex}
                    </label>
                    <input
                      id={`rename-param-${pp.segmentIndex}`}
                      type="text"
                      className="text-input mono"
                      style={{ minWidth: 0, width: '100%' }}
                      value={
                        overrides.paramNameOverrides?.[activeCluster.id]?.[pp.name] ??
                        pp.name
                      }
                      onChange={(e) => {
                        const nextVal = e.target.value.trim();
                        if (!nextVal) return;
                        onUpdateOverrides({
                          ...overrides,
                          paramNameOverrides: {
                            ...(overrides.paramNameOverrides ?? {}),
                            [activeCluster.id]: {
                              ...(overrides.paramNameOverrides?.[activeCluster.id] ?? {}),
                              [pp.name]: nextVal,
                            },
                          },
                        });
                      }}
                    />
                  </div>
                ))}
              </div>
            )}

            <div className="tab-strip" role="tablist" aria-label="Endpoint details">
              <button
                type="button"
                role="tab"
                aria-selected={inspectorTab === 'schema'}
                className={`btn btn-sm ${inspectorTab === 'schema' ? 'btn-active' : ''}`}
                onClick={() => setInspectorTab('schema')}
              >
                Schema
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={inspectorTab === 'request'}
                className={`btn btn-sm ${inspectorTab === 'request' ? 'btn-active' : ''}`}
                onClick={() => setInspectorTab('request')}
              >
                Request
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={inspectorTab === 'response'}
                className={`btn btn-sm ${inspectorTab === 'response' ? 'btn-active' : ''}`}
                onClick={() => setInspectorTab('response')}
              >
                Response
              </button>
            </div>

            {inspectorTab === 'schema' && activeSchema && (
              <pre
                className="code-block"
                style={{ maxHeight: 210 }}
                tabIndex={0}
                aria-label="Inferred Zod schema code"
              >
                {activeSchema.zodBlock}
              </pre>
            )}

            {inspectorTab === 'schema' && !activeSchema && (
              <div style={{ fontSize: 12, color: 'var(--color-muted-foreground)' }}>
                Endpoint is excluded from the active export slice.
              </div>
            )}

            {inspectorTab === 'request' && (
              <pre
                className="code-block"
                style={{ maxHeight: 210 }}
                tabIndex={0}
                aria-label="Sanitized sample request JSON"
              >
                {JSON.stringify(
                  {
                    method: activeCluster.method,
                    url: activeCluster.entries[0]?.url,
                    encoding: activeCluster.requestBodyEncoding,
                    queryParams: activeCluster.entries[0]?.queryParams ?? {},
                    headers: activeCluster.entries[0]?.requestHeaders ?? {},
                    body: activeCluster.entries[0]?.requestBody ?? null,
                  },
                  null,
                  2,
                )}
              </pre>
            )}

            {inspectorTab === 'response' && (
              <pre
                className="code-block"
                style={{ maxHeight: 210 }}
                tabIndex={0}
                aria-label="Sanitized sample response JSON"
              >
                {JSON.stringify(
                  {
                    status: activeCluster.entries[0]?.status,
                    cookies: activeCluster.entries[0]?.responseCookies ?? {},
                    body: activeCluster.entries[0]?.responseBody ?? null,
                  },
                  null,
                  2,
                )}
              </pre>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
