'use client';

import type { DependencyEdge, DependencyGraph } from '@har2flow/chain-solver';
import { ZoomIn, ZoomOut } from 'lucide-react';
import { useState } from 'react';

interface AuthChainDagProps {
  graph: DependencyGraph;
  selectedClusterId: string;
  selectedEdgeId: string;
  onSelectCluster: (clusterId: string) => void;
  onSelectEdge: (edgeId: string) => void;
}

const TOKEN_COLORS: Record<DependencyEdge['tokenKind'], string> = {
  jwt: '#22c55e',
  oauth_token: '#22c55e',
  session_cookie: '#38bdf8',
  csrf: '#f59e0b',
  api_key: '#22c55e',
  cursor: '#a78bfa',
  entity_id: '#a78bfa',
  other: '#94a3b8',
};

type TokenFilter = 'all' | 'bearer' | 'cookie' | 'csrf' | 'entity';

function matchesTokenFilter(kind: DependencyEdge['tokenKind'], filter: TokenFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'bearer') return kind === 'jwt' || kind === 'oauth_token' || kind === 'api_key';
  if (filter === 'cookie') return kind === 'session_cookie';
  if (filter === 'csrf') return kind === 'csrf';
  return kind === 'entity_id' || kind === 'cursor' || kind === 'other';
}

export function AuthChainDag({
  graph,
  selectedClusterId,
  selectedEdgeId,
  onSelectCluster,
  onSelectEdge,
}: AuthChainDagProps) {
  const [zoom, setZoom] = useState(1);
  const [tokenFilter, setTokenFilter] = useState<TokenFilter>('all');
  const [focusHighlight, setFocusHighlight] = useState(false);

  const clusters = graph.clusters;
  const visibleEdges = graph.edges.filter((e) => matchesTokenFilter(e.tokenKind, tokenFilter));

  const nodeWidth = 172;
  const nodeHeight = 74;
  const gapX = 32;
  const startX = 16;
  const nodeY = 122;

  const baseWidth = Math.max(
    640,
    startX * 2 + clusters.length * nodeWidth + Math.max(0, clusters.length - 1) * gapX,
  );
  const baseHeight = 232;

  const clusterPositions = new Map<string, { x: number; y: number; cx: number; topY: number }>();
  clusters.forEach((c, idx) => {
    const x = startX + idx * (nodeWidth + gapX);
    clusterPositions.set(c.id, {
      x,
      y: nodeY,
      cx: x + nodeWidth / 2,
      topY: nodeY,
    });
  });

  const activeEdge =
    visibleEdges.find((e) => e.id === selectedEdgeId) ?? visibleEdges[0] ?? null;
  const activeEval = activeEdge
    ? graph.evaluations.find((ev) => ev.edgeId === activeEdge.id) ?? null
    : null;

  const connectedToSelected = new Set<string>([selectedClusterId]);
  if (focusHighlight && selectedClusterId) {
    for (const e of visibleEdges) {
      if (e.sourceClusterId === selectedClusterId || e.targetClusterId === selectedClusterId) {
        connectedToSelected.add(e.sourceClusterId);
        connectedToSelected.add(e.targetClusterId);
      }
    }
  }

  return (
    <section className="panel" aria-label="Authentication and data dependency graph">
      <div className="panel-header">
        <h2 className="panel-title">Auth &amp; Token Dependency Graph</h2>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
          <div className="tab-strip" role="group" aria-label="Filter dependency edges">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'bearer', label: 'Bearer/OAuth' },
                { id: 'cookie', label: 'Cookie' },
                { id: 'csrf', label: 'CSRF' },
                { id: 'entity', label: 'ID/Cursor' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={tokenFilter === f.id}
                className={`btn btn-sm ${tokenFilter === f.id ? 'btn-active' : ''}`}
                onClick={() => setTokenFilter(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            aria-pressed={focusHighlight}
            className={`btn btn-sm ${focusHighlight ? 'btn-active' : ''}`}
            onClick={() => setFocusHighlight((prev) => !prev)}
          >
            Focus Selected
          </button>

          <button
            type="button"
            className="btn btn-sm"
            aria-label="Zoom out graph"
            onClick={() => setZoom((z) => Math.max(0.65, Number((z - 0.15).toFixed(2))))}
          >
            <ZoomOut size={13} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="btn btn-sm tabular"
            aria-label="Reset graph zoom"
            onClick={() => setZoom(1)}
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            className="btn btn-sm"
            aria-label="Zoom in graph"
            onClick={() => setZoom((z) => Math.min(1.6, Number((z + 0.15).toFixed(2))))}
          >
            <ZoomIn size={13} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="panel-body">
        <div className="dag-scroll">
          <svg
            width={Math.round(baseWidth * zoom)}
            height={Math.round(baseHeight * zoom)}
            viewBox={`0 0 ${baseWidth} ${baseHeight}`}
            aria-label="Directed acyclic graph showing token and ID propagation across API steps"
          >
            <defs>
              <marker id="arrow-default" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto">
                <polygon points="0 0, 8 3, 0 6" fill="#64748b" />
              </marker>
              <marker id="arrow-active" markerWidth="9" markerHeight="7" refX="8" refY="3.5" orient="auto">
                <polygon points="0 0, 9 3.5, 0 7" fill="#f8fafc" />
              </marker>
            </defs>

            {/* Sequential execution connectors */}
            {clusters.slice(0, -1).map((c, idx) => {
              const from = clusterPositions.get(c.id)!;
              const to = clusterPositions.get(clusters[idx + 1]!.id)!;
              return (
                <line
                  key={`seq-${c.id}`}
                  x1={from.x + nodeWidth}
                  y1={from.y + nodeHeight / 2}
                  x2={to.x - 4}
                  y2={to.y + nodeHeight / 2}
                  stroke="#334155"
                  strokeWidth={1.5}
                  strokeDasharray="4 4"
                  markerEnd="url(#arrow-default)"
                />
              );
            })}

            {/* Dependency arcs */}
            {visibleEdges.map((edge, edgeIdx) => {
              const src = clusterPositions.get(edge.sourceClusterId);
              const dst = clusterPositions.get(edge.targetClusterId);
              if (!src || !dst) return null;

              const isSelected = activeEdge?.id === edge.id;
              const isRelated =
                !focusHighlight ||
                edge.sourceClusterId === selectedClusterId ||
                edge.targetClusterId === selectedClusterId;
              const color = TOKEN_COLORS[edge.tokenKind];
              const isSelfLoop = edge.sourceClusterId === edge.targetClusterId;
              const arcHeight = isSelfLoop
                ? 54
                : Math.min(104, 28 + Math.abs(dst.cx - src.cx) * 0.14 + (edgeIdx % 3) * 11);

              const pathD = isSelfLoop
                ? `M ${src.cx - 24} ${src.topY} C ${src.cx - 24} ${src.topY - arcHeight}, ${src.cx + 24} ${src.topY - arcHeight}, ${src.cx + 24} ${src.topY - 3}`
                : `M ${src.cx} ${src.topY} Q ${(src.cx + dst.cx) / 2} ${src.topY - arcHeight}, ${dst.cx} ${dst.topY - 3}`;

              return (
                <g
                  key={edge.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`Inspect dependency ${edge.sourceKey} from ${edge.sourceStepName} to ${edge.targetStepName} (${edge.targetBindingLabel})`}
                  style={{ cursor: 'pointer', opacity: isRelated ? 1 : 0.18 }}
                  onClick={() => onSelectEdge(edge.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectEdge(edge.id);
                    }
                  }}
                >
                  <path d={pathD} fill="none" stroke="transparent" strokeWidth={12} />
                  <path
                    d={pathD}
                    fill="none"
                    stroke={isSelected ? '#f8fafc' : color}
                    strokeWidth={isSelected ? 2.5 : 1.5}
                    strokeOpacity={isSelected ? 1 : 0.78}
                    markerEnd={isSelected ? 'url(#arrow-active)' : undefined}
                  />
                </g>
              );
            })}

            {/* Step Nodes */}
            {clusters.map((cluster, idx) => {
              const pos = clusterPositions.get(cluster.id)!;
              const isSelected = cluster.id === selectedClusterId;
              const isDimmed = focusHighlight && !connectedToSelected.has(cluster.id);
              const shortPath =
                cluster.parameterizedPath.length > 26
                  ? `...${cluster.parameterizedPath.slice(-23)}`
                  : cluster.parameterizedPath;

              return (
                <g
                  key={cluster.id}
                  role="button"
                  tabIndex={0}
                  style={{ cursor: 'pointer', opacity: isDimmed ? 0.3 : 1 }}
                  onClick={() => onSelectCluster(cluster.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectCluster(cluster.id);
                    }
                  }}
                >
                  <rect
                    x={pos.x}
                    y={pos.y}
                    width={nodeWidth}
                    height={nodeHeight}
                    rx={8}
                    fill={isSelected ? '#14261f' : '#0e1223'}
                    stroke={isSelected ? '#22c55e' : '#334155'}
                    strokeWidth={isSelected ? 2 : 1}
                  />
                  <text
                    x={pos.x + 10}
                    y={pos.y + 20}
                    fill="#94a3b8"
                    fontSize={11}
                    fontFamily="var(--font-mono)"
                  >
                    {`#${idx + 1} ${cluster.method}`}
                  </text>
                  <text
                    x={pos.x + nodeWidth - 10}
                    y={pos.y + 20}
                    textAnchor="end"
                    fill={
                      cluster.role === 'auth_root'
                        ? '#86efac'
                        : cluster.role === 'csrf_handshake'
                          ? '#fcd34d'
                          : cluster.role === 'state_mutation'
                            ? '#fda4af'
                            : '#7dd3fc'
                    }
                    fontSize={10}
                    fontFamily="var(--font-sans)"
                  >
                    {cluster.role.replace('_', ' ')}
                  </text>
                  <text
                    x={pos.x + 10}
                    y={pos.y + 44}
                    fill="#f8fafc"
                    fontSize={11.5}
                    fontFamily="var(--font-mono)"
                  >
                    {shortPath}
                  </text>
                  <text
                    x={pos.x + 10}
                    y={pos.y + 62}
                    fill="#94a3b8"
                    fontSize={10.5}
                    fontFamily="var(--font-sans)"
                  >
                    {cluster.entries.length} {cluster.entries.length === 1 ? 'request' : 'requests'}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {visibleEdges.length > 0 && (
          <div className="edge-chip-list" role="listbox" aria-label="Inferred dependency bindings">
            {visibleEdges.map((edge) => {
              const isSelected = activeEdge?.id === edge.id;
              return (
                <button
                  key={edge.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`edge-chip ${isSelected ? 'is-selected' : ''}`}
                  onClick={() => onSelectEdge(edge.id)}
                >
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: '999px',
                      backgroundColor: TOKEN_COLORS[edge.tokenKind],
                      display: 'inline-block',
                    }}
                    aria-hidden="true"
                  />
                  <span className="mono" style={{ fontSize: 11 }}>
                    {edge.sourceKey} -&gt; {edge.targetBindingLabel}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {activeEdge && (
          <div className="eval-box" aria-label="Live n8n expression evaluator">
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>
                Expression Trace: {activeEdge.sourceStepName} ({activeEdge.sourcePath}) to{' '}
                {activeEdge.targetStepName} ({activeEdge.targetBindingLabel})
              </span>
              <span className="role-pill tabular">
                confidence {(activeEdge.confidence * 100).toFixed(0)}% ·{' '}
                {activeEval?.verified ? 'verified' : 'unverified'}
              </span>
            </div>
            <div className="mono" style={{ fontSize: 12, color: '#86efac', overflowWrap: 'anywhere' }}>
              {activeEdge.n8nExpression}
            </div>
            {activeEval && (
              <div style={{ fontSize: 12, color: 'var(--color-muted-foreground)' }}>
                <span>Evaluated sample value: </span>
                <code className="mono" style={{ color: 'var(--color-foreground)' }}>
                  {activeEval.sourceValuePreview}
                </code>
                <span> ({activeEval.note})</span>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
