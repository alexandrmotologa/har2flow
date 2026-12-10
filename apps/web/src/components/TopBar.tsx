'use client';

import { ClipboardPaste, History, Lock, Upload, Workflow } from 'lucide-react';
import { useRef } from 'react';
import { SAMPLE_CAPTURES, type SampleCapture } from '../samples';

interface TopBarProps {
  activeSampleId: SampleCapture['id'] | 'custom';
  customFileName: string | null;
  compileMs: number;
  isCompiling: boolean;
  savedCount: number;
  onSelectSample: (sample: SampleCapture) => void;
  onUploadFile: (file: File) => void;
  onOpenPasteModal: () => void;
  onOpenHistoryModal: () => void;
}

export function TopBar({
  activeSampleId,
  customFileName,
  compileMs,
  isCompiling,
  savedCount,
  onSelectSample,
  onUploadFile,
  onOpenPasteModal,
  onOpenHistoryModal,
}: TopBarProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  return (
    <header className="topbar">
      <div className="brand-group">
        <span className="brand-mark" aria-hidden="true">
          <Workflow size={18} />
        </span>
        <div>
          <h1 className="brand-title">har2flow</h1>
          <div style={{ fontSize: 12, color: 'var(--color-muted-foreground)' }}>
            {customFileName ? `Active capture: ${customFileName}` : 'Browser HAR to n8n & MCP Compiler'}
          </div>
        </div>
        <span
          className="privacy-pill tabular"
          title="All parsing, redaction, and code generation run strictly in your browser Web Worker"
        >
          <Lock size={13} aria-hidden="true" />
          <span>
            {isCompiling
              ? 'Compiling in Worker...'
              : `Local Browser Worker · 0 Uploads (${compileMs} ms)`}
          </span>
        </span>
      </div>

      <div className="toolbar-actions">
        <div className="sample-switcher" role="group" aria-label="Sample HAR captures">
          {SAMPLE_CAPTURES.map((sample) => {
            const isSelected = activeSampleId === sample.id;
            return (
              <button
                key={sample.id}
                type="button"
                className={`btn btn-sm ${isSelected ? 'btn-active' : ''}`}
                aria-pressed={isSelected}
                onClick={() => onSelectSample(sample)}
              >
                {sample.label}
              </button>
            );
          })}
        </div>

        <button type="button" className="btn btn-sm" onClick={onOpenPasteModal}>
          <ClipboardPaste size={14} aria-hidden="true" />
          <span>Paste cURL/HAR</span>
        </button>

        <button type="button" className="btn btn-sm tabular" onClick={onOpenHistoryModal}>
          <History size={14} aria-hidden="true" />
          <span>History ({savedCount})</span>
        </button>

        <input
          ref={inputRef}
          type="file"
          accept=".har,.json,application/json"
          aria-label="Upload .har file"
          style={{ display: 'none' }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onUploadFile(file);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => inputRef.current?.click()}
        >
          <Upload size={14} aria-hidden="true" />
          <span>Open .har File</span>
        </button>
      </div>
    </header>
  );
}
