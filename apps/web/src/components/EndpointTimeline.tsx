'use client';

import type { DependencyGraph, EndpointCluster } from '@har2flow/chain-solver';
import type { EndpointSchemaBundle } from '@har2flow/schema-inferrer';

interface EndpointTimelineProps {
  graph: DependencyGraph;
  endpoints: EndpointSchemaBundle[];
  selectedClusterId: string;
  onSelectCluster: (clusterId: string) => void;
}

const ROLE_LABELS: Record<EndpointCluster['role'], string> = {
  auth_root: 'Auth Root',
  csrf_handshake: 'CSRF Handshake',
  read_query: 'Read Query',
  state_mutation: 'State Mutation',
};

export function EndpointTimeline({
  graph,
  endpoints,
  selectedClusterId,
  onSelectCluster,
}: EndpointTimelineProps) {
  const activeCluster =
    graph.clusters.find((c) => c.id === selectedClusterId) ?? graph.clusters[0] ?? null;
  const activeSchema = endpoints.find((e) => e.clusterId === activeCluster?.id) ?? null;

  return (
    <aside className="panel" aria-label="Clustered endpoints">
      <div className="panel-header">
        <h2 className="panel-title">Endpoint Timeline</h2>
        <span className="role-pill tabular">{graph.clusters.length} routes</span>
      </div>
      <div className="panel-body">
        <div className="endpoint-list" role="listbox" aria-label="Detected API endpoints">
          {graph.clusters.map((cluster, idx) => {
            const isSelected = cluster.id === activeCluster?.id;
            const incomingCount = graph.edges.filter(
              (e) => e.targetClusterId === cluster.id,
            ).length;
            const outgoingCount = graph.edges.filter(
              (e) => e.sourceClusterId === cluster.id,
            ).length;

            return (
              <button
                key={cluster.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                className={`endpoint-item ${isSelected ? 'is-selected' : ''}`}
                onClick={() => onSelectCluster(cluster.id)}
              >
                <div className="endpoint-top">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                    <span className="mono tabular" style={{ fontSize: 11, color: 'var(--color-muted-foreground)' }}>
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
                  <span>{cluster.entries.length} {cluster.entries.length === 1 ? 'hit' : 'hits'}</span>
                  <span>in: {incomingCount}</span>
                  <span>out: {outgoingCount}</span>
                  {cluster.pathParams.length > 0 && (
                    <span>params: {cluster.pathParams.map((p) => p.name).join(', ')}</span>
                  )}
                </div>
              </button>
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
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <h3 className="panel-title">Endpoint Inspector</h3>
              <span className="mono" style={{ fontSize: 11, color: 'var(--color-muted-foreground)' }}>
                {activeCluster.operationId}
              </span>
            </div>

            {activeSchema && (
              <div>
                <div className="stat-label" style={{ marginBottom: 4 }}>
                  Inferred Zod Schema
                </div>
                <pre
                  className="code-block"
                  style={{ maxHeight: 200 }}
                  tabIndex={0}
                  aria-label="Inferred Zod schema code"
                >
                  {activeSchema.zodBlock}
                </pre>
              </div>
            )}

            {activeCluster.entries[0]?.responseBody !== null &&
              activeCluster.entries[0]?.responseBody !== undefined && (
                <div>
                  <div className="stat-label" style={{ marginBottom: 4 }}>
                    Sanitized Sample Response
                  </div>
                  <pre
                    className="code-block"
                    style={{ maxHeight: 170 }}
                    tabIndex={0}
                    aria-label="Sanitized sample response JSON"
                  >
                    {JSON.stringify(activeCluster.entries[0].responseBody, null, 2)}
                  </pre>
                </div>
              )}
          </div>
        )}
      </div>
    </aside>
  );
}
