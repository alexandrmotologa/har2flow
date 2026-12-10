'use client';

import type { NoiseCategory, StrippedEntrySummary } from '@har2flow/har-core';
import { RotateCcw, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

interface NoiseInspectorDrawerProps {
  open: boolean;
  stripped: StrippedEntrySummary[];
  breakdown: Record<NoiseCategory, number>;
  onRestoreDomain: (hostname: string) => void;
  onClose: () => void;
}

const CATEGORIES: Array<{ id: 'all' | NoiseCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'static_asset', label: 'Static Assets' },
  { id: 'tracker_domain', label: 'Trackers' },
  { id: 'cors_preflight', label: 'CORS Preflight' },
  { id: 'non_api_mime', label: 'Non-API MIME' },
  { id: 'excluded_domain', label: 'Custom Excluded' },
];

function extractHost(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return '';
  }
}

export function NoiseInspectorDrawer({
  open,
  stripped,
  breakdown,
  onRestoreDomain,
  onClose,
}: NoiseInspectorDrawerProps) {
  const [category, setCategory] = useState<'all' | NoiseCategory>('all');
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    openerRef.current = document.activeElement as HTMLElement | null;
    closeBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      openerRef.current?.focus();
    };
  }, [open, onClose]);

  const filtered = useMemo(() => {
    const list =
      category === 'all' ? stripped : stripped.filter((s) => s.category === category);
    return list.slice(0, 120);
  }, [stripped, category]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="noise-inspector-title"
      >
        <div className="panel-header">
          <h2 id="noise-inspector-title" className="panel-title">
            Stripped Noise Inspector ({stripped.length} entries)
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="btn btn-sm"
            aria-label="Close stripped noise inspector"
            onClick={onClose}
          >
            <X size={14} aria-hidden="true" />
            <span>Close</span>
          </button>
        </div>

        <div className="modal-body">
          <div className="tab-strip" role="tablist" aria-label="Filter stripped entries by category">
            {CATEGORIES.map((cat) => {
              const count = cat.id === 'all' ? stripped.length : breakdown[cat.id];
              const isSelected = category === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  className={`btn btn-sm tabular ${isSelected ? 'btn-active' : ''}`}
                  onClick={() => setCategory(cat.id)}
                >
                  {cat.label} ({count})
                </button>
              );
            })}
          </div>

          <div
            className="audit-table-wrap"
            tabIndex={0}
            aria-label="Stripped HTTP entries table"
          >
            <table className="audit-table">
              <thead>
                <tr>
                  <th>Method</th>
                  <th>URL</th>
                  <th>Category</th>
                  <th>Reason</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((item) => {
                  const host = extractHost(item.url);
                  return (
                    <tr key={`${item.index}-${item.url}`}>
                      <td className="mono">{item.method}</td>
                      <td className="mono" style={{ maxWidth: 320, overflowWrap: 'anywhere' }}>
                        {item.url}
                      </td>
                      <td className="mono">{item.category}</td>
                      <td>{item.reason}</td>
                      <td>
                        {host && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => onRestoreDomain(host)}
                          >
                            <RotateCcw size={12} aria-hidden="true" />
                            <span>Restore {host}</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={5} style={{ color: 'var(--color-muted-foreground)' }}>
                      No stripped requests in this category.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
