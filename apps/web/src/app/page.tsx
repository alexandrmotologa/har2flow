'use client';

import { compileHarProject, type CompiledHarProject } from '@har2flow/emitters';
import {
  DEFAULT_HAR_FILTER_CONFIG,
  type HarArchive,
  type HarFilterConfig,
} from '@har2flow/har-core';
import { FileCode2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { AuthChainDag } from '../components/AuthChainDag';
import { EndpointTimeline } from '../components/EndpointTimeline';
import { ExportStudio } from '../components/ExportStudio';
import { MetricsStrip } from '../components/MetricsStrip';
import { SecurityAuditDrawer } from '../components/SecurityAuditDrawer';
import { TopBar } from '../components/TopBar';
import { SAMPLE_CAPTURES, type SampleCapture } from '../samples';

export default function Har2FlowWorkbenchPage() {
  const [activeSampleId, setActiveSampleId] = useState<SampleCapture['id'] | 'custom'>('erp-invoices');
  const [customArchive, setCustomArchive] = useState<HarArchive | null>(null);
  const [customFileName, setCustomFileName] = useState<string | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [config, setConfig] = useState<HarFilterConfig>({
    ...DEFAULT_HAR_FILTER_CONFIG,
    salt: 'browser-session-workbench',
  });

  const [selectedClusterId, setSelectedClusterId] = useState<string>('');
  const [selectedEdgeId, setSelectedEdgeId] = useState<string>('');
  const [auditOpen, setAuditOpen] = useState(false);

  const activeArchive: HarArchive = useMemo(() => {
    if (activeSampleId === 'custom' && customArchive) {
      return customArchive;
    }
    return (
      SAMPLE_CAPTURES.find((s) => s.id === activeSampleId)?.archive ??
      SAMPLE_CAPTURES[0]!.archive
    );
  }, [activeSampleId, customArchive]);

  const { compiled, compileMs, error }: {
    compiled: CompiledHarProject | null;
    compileMs: number;
    error: string | null;
  } = useMemo(() => {
    const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
    try {
      const result = compileHarProject(activeArchive, config);
      const end = typeof performance !== 'undefined' ? performance.now() : Date.now();
      return {
        compiled: result,
        compileMs: Math.max(1, Math.round(end - start)),
        error: null,
      };
    } catch (err) {
      return {
        compiled: null,
        compileMs: 0,
        error: err instanceof Error ? err.message : 'Failed to parse HAR archive',
      };
    }
  }, [activeArchive, config]);

  const handleSelectSample = (sample: SampleCapture) => {
    setParseError(null);
    setCustomFileName(null);
    setActiveSampleId(sample.id);
    setSelectedClusterId('');
    setSelectedEdgeId('');
  };

  const handleUploadFile = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as HarArchive;
      // Validate immediately before replacing active capture
      compileHarProject(parsed, config);
      setCustomArchive(parsed);
      setCustomFileName(file.name);
      setActiveSampleId('custom');
      setParseError(null);
      setSelectedClusterId('');
      setSelectedEdgeId('');
    } catch (err) {
      setParseError(
        `Could not parse "${file.name}": ${err instanceof Error ? err.message : 'Invalid HAR 1.2 JSON'}`,
      );
    }
  };

  const activeSampleMeta = SAMPLE_CAPTURES.find((s) => s.id === activeSampleId);

  return (
    <main className="app-shell">
      <TopBar
        activeSampleId={activeSampleId}
        customFileName={customFileName}
        compileMs={compileMs}
        onSelectSample={handleSelectSample}
        onUploadFile={handleUploadFile}
      />

      <div
        className={`dropzone ${isDragging ? 'is-dragging' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          const file = e.dataTransfer.files?.[0];
          if (file) void handleUploadFile(file);
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <FileCode2 size={16} color="#94a3b8" aria-hidden="true" />
          <span style={{ fontSize: 13 }}>
            {activeSampleMeta
              ? `${activeSampleMeta.portalType}: ${activeSampleMeta.summary}`
              : `Loaded ${customFileName ?? 'custom capture'} locally in browser memory.`}
          </span>
        </div>
        <span style={{ fontSize: 12, color: 'var(--color-muted-foreground)' }}>
          Drop any Chrome DevTools .har file here
        </span>
      </div>

      {(parseError || error) && (
        <div className="error-banner" role="alert">
          {parseError || error}
        </div>
      )}

      {compiled && (
        <>
          <MetricsStrip
            compiled={compiled}
            config={config}
            onUpdateConfig={(patch) => setConfig((prev) => ({ ...prev, ...patch }))}
            onOpenSecurityAudit={() => setAuditOpen(true)}
          />

          <div className="workbench-grid">
            <EndpointTimeline
              graph={compiled.graph}
              endpoints={compiled.spec.endpoints}
              selectedClusterId={
                selectedClusterId || compiled.graph.clusters[0]?.id || ''
              }
              onSelectCluster={(id) => setSelectedClusterId(id)}
            />

            <div className="right-stack">
              <AuthChainDag
                graph={compiled.graph}
                selectedClusterId={
                  selectedClusterId || compiled.graph.clusters[0]?.id || ''
                }
                selectedEdgeId={selectedEdgeId || compiled.graph.edges[0]?.id || ''}
                onSelectCluster={(id) => setSelectedClusterId(id)}
                onSelectEdge={(id) => setSelectedEdgeId(id)}
              />

              <ExportStudio compiled={compiled} />
            </div>
          </div>

          <SecurityAuditDrawer
            open={auditOpen}
            compiled={compiled}
            onClose={() => setAuditOpen(false)}
          />
        </>
      )}
    </main>
  );
}
