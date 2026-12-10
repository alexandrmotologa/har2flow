'use client';

import type { GraphOverrides } from '@har2flow/chain-solver';
import {
  DEFAULT_HAR_FILTER_CONFIG,
  type HarArchive,
  type HarFilterConfig,
} from '@har2flow/har-core';
import { FileCode2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AuthChainDag } from '../components/AuthChainDag';
import { EndpointTimeline } from '../components/EndpointTimeline';
import { ExportStudio } from '../components/ExportStudio';
import { MetricsStrip } from '../components/MetricsStrip';
import { NoiseInspectorDrawer } from '../components/NoiseInspectorDrawer';
import { PasteCaptureModal } from '../components/PasteCaptureModal';
import { SecurityAuditDrawer } from '../components/SecurityAuditDrawer';
import { SessionHistoryModal } from '../components/SessionHistoryModal';
import { TopBar } from '../components/TopBar';
import {
  deleteLocalSession,
  listSavedSessions,
  saveLocalSession,
  type SavedSessionRecord,
} from '../lib/session-db';
import { useHarCompiler } from '../lib/use-har-compiler';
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
  const [overrides, setOverrides] = useState<GraphOverrides>({});

  const [selectedClusterId, setSelectedClusterId] = useState<string>('');
  const [selectedEdgeId, setSelectedEdgeId] = useState<string>('');
  const [auditOpen, setAuditOpen] = useState(false);
  const [noiseOpen, setNoiseOpen] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [savedSessions, setSavedSessions] = useState<SavedSessionRecord[]>([]);

  const activeArchive: HarArchive = useMemo(() => {
    if (activeSampleId === 'custom' && customArchive) {
      return customArchive;
    }
    return (
      SAMPLE_CAPTURES.find((s) => s.id === activeSampleId)?.archive ??
      SAMPLE_CAPTURES[0]!.archive
    );
  }, [activeSampleId, customArchive]);

  const { compiled, compileMs, isCompiling, error, parseAndCompileRawText } = useHarCompiler(
    activeArchive,
    config,
    overrides,
  );

  useEffect(() => {
    void listSavedSessions().then(setSavedSessions);
  }, []);

  const persistCustomArchive = useCallback(async (archive: HarArchive, name: string) => {
    const firstUrl = archive.log.entries[0]?.request.url ?? '';
    let primaryOrigin = '';
    try {
      primaryOrigin = firstUrl ? new URL(firstUrl).origin : '';
    } catch {
      primaryOrigin = '';
    }
    const record: SavedSessionRecord = {
      id: `sess_${Date.now()}`,
      name,
      savedAt: new Date().toISOString(),
      rawCount: archive.log.entries.length,
      primaryOrigin,
      archive,
    };
    await saveLocalSession(record);
    const updated = await listSavedSessions();
    setSavedSessions(updated);
  }, []);

  const handleSelectSample = (sample: SampleCapture) => {
    setParseError(null);
    setCustomFileName(null);
    setActiveSampleId(sample.id);
    setOverrides({});
    setSelectedClusterId('');
    setSelectedEdgeId('');
  };

  const handleUploadFile = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = await parseAndCompileRawText(text);
      setCustomArchive(parsed);
      setCustomFileName(file.name);
      setActiveSampleId('custom');
      setOverrides({});
      setParseError(null);
      setSelectedClusterId('');
      setSelectedEdgeId('');
      await persistCustomArchive(parsed, file.name);
    } catch (err) {
      setParseError(
        `Could not parse "${file.name}": ${err instanceof Error ? err.message : 'Invalid HAR 1.2 JSON'}`,
      );
    }
  };

  const handlePasteSubmit = async (rawText: string, label: string) => {
    const parsed = await parseAndCompileRawText(rawText);
    setCustomArchive(parsed);
    setCustomFileName(label);
    setActiveSampleId('custom');
    setOverrides({});
    setParseError(null);
    setSelectedClusterId('');
    setSelectedEdgeId('');
    await persistCustomArchive(parsed, label);
  };

  // Global Ctrl+V / Cmd+V shortcut when focus is outside text inputs
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || pasteOpen) return;
      const pasted = e.clipboardData?.getData('text');
      if (!pasted) return;
      const looksLikeCapture =
        pasted.trim().startsWith('{') ||
        /\bfetch\s*\(/.test(pasted) ||
        /^\s*curl\s+/m.test(pasted);
      if (!looksLikeCapture) return;
      e.preventDefault();
      void handlePasteSubmit(pasted, `pasted-${new Date().toLocaleTimeString()}`).catch((err) => {
        setParseError(err instanceof Error ? err.message : 'Failed to parse pasted capture');
      });
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  const handleRestoreDomain = (hostname: string) => {
    setConfig((prev) => ({
      ...prev,
      excludeDomains: prev.excludeDomains.filter((d) => d !== hostname),
      forceIncludeDomains: Array.from(new Set([...(prev.forceIncludeDomains ?? []), hostname])),
    }));
  };

  const activeSampleMeta = SAMPLE_CAPTURES.find((s) => s.id === activeSampleId);

  return (
    <main className="app-shell">
      <TopBar
        activeSampleId={activeSampleId}
        customFileName={customFileName}
        compileMs={compileMs}
        isCompiling={isCompiling}
        savedCount={savedSessions.length}
        onSelectSample={handleSelectSample}
        onUploadFile={handleUploadFile}
        onOpenPasteModal={() => setPasteOpen(true)}
        onOpenHistoryModal={() => setHistoryOpen(true)}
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
          Drop .har file or press Ctrl+V to paste HAR / DevTools fetch() / cURL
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
            onOpenNoiseInspector={() => setNoiseOpen(true)}
          />

          <div className="workbench-grid">
            <EndpointTimeline
              graph={compiled.graph}
              endpoints={compiled.spec.endpoints}
              overrides={overrides}
              selectedClusterId={
                selectedClusterId || compiled.graph.allClusters[0]?.id || ''
              }
              onSelectCluster={(id) => setSelectedClusterId(id)}
              onUpdateOverrides={setOverrides}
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

          <NoiseInspectorDrawer
            open={noiseOpen}
            stripped={compiled.pipeline.stripped}
            breakdown={compiled.pipeline.stats.breakdown}
            onRestoreDomain={handleRestoreDomain}
            onClose={() => setNoiseOpen(false)}
          />
        </>
      )}

      <PasteCaptureModal
        open={pasteOpen}
        onClose={() => setPasteOpen(false)}
        onSubmitCapture={handlePasteSubmit}
      />

      <SessionHistoryModal
        open={historyOpen}
        sessions={savedSessions}
        onLoadSession={(rec) => {
          setCustomArchive(rec.archive);
          setCustomFileName(rec.name);
          setActiveSampleId('custom');
          setOverrides({});
          setParseError(null);
          setSelectedClusterId('');
          setSelectedEdgeId('');
        }}
        onDeleteSession={(id) => {
          void deleteLocalSession(id).then(() => listSavedSessions().then(setSavedSessions));
        }}
        onClose={() => setHistoryOpen(false)}
      />
    </main>
  );
}
