'use client';

import { Trash2, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { SavedSessionRecord } from '../lib/session-db';

interface SessionHistoryModalProps {
  open: boolean;
  sessions: SavedSessionRecord[];
  onLoadSession: (record: SavedSessionRecord) => void;
  onDeleteSession: (id: string) => void;
  onClose: () => void;
}

export function SessionHistoryModal({
  open,
  sessions,
  onLoadSession,
  onDeleteSession,
  onClose,
}: SessionHistoryModalProps) {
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
        aria-labelledby="session-history-title"
      >
        <div className="panel-header">
          <h2 id="session-history-title" className="panel-title">
            Local Browser Session History ({sessions.length})
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="btn btn-sm"
            aria-label="Close session history"
            onClick={onClose}
          >
            <X size={14} aria-hidden="true" />
            <span>Close</span>
          </button>
        </div>

        <div className="modal-body">
          <div style={{ fontSize: 12, color: 'var(--color-muted-foreground)' }}>
            Stored strictly inside browser IndexedDB on this device. Zero cloud sync or uploads.
          </div>

          <div className="audit-table-wrap" tabIndex={0} aria-label="Saved local HAR sessions">
            <table className="audit-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Origin</th>
                  <th>Requests</th>
                  <th>Saved</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td style={{ fontWeight: 500 }}>{s.name}</td>
                    <td className="mono">{s.primaryOrigin || 'unknown'}</td>
                    <td className="tabular">{s.rawCount}</td>
                    <td className="tabular">{new Date(s.savedAt).toLocaleString()}</td>
                    <td>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => {
                            onLoadSession(s);
                            onClose();
                          }}
                        >
                          Load
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          aria-label={`Delete saved session ${s.name}`}
                          onClick={() => onDeleteSession(s.id)}
                        >
                          <Trash2 size={12} aria-hidden="true" />
                          <span>Delete</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {sessions.length === 0 && (
                  <tr>
                    <td colSpan={5} style={{ color: 'var(--color-muted-foreground)' }}>
                      No custom sessions saved locally yet. Upload or paste a capture to store it here.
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
