'use client';

import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

interface PasteCaptureModalProps {
  open: boolean;
  onClose: () => void;
  onSubmitCapture: (rawText: string, label: string) => Promise<void>;
}

export function PasteCaptureModal({
  open,
  onClose,
  onSubmitCapture,
}: PasteCaptureModalProps) {
  const [text, setText] = useState('');
  const [label, setLabel] = useState('clipboard-capture');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    openerRef.current = document.activeElement as HTMLElement | null;
    textareaRef.current?.focus();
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

  const handleCompile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await onSubmitCapture(text, label.trim() || 'clipboard-capture');
      setText('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse pasted capture');
    } finally {
      setSubmitting(false);
    }
  };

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
        aria-labelledby="paste-capture-title"
      >
        <div className="panel-header">
          <h2 id="paste-capture-title" className="panel-title">
            Paste HAR JSON, DevTools fetch(), or cURL
          </h2>
          <button
            type="button"
            className="btn btn-sm"
            aria-label="Close paste dialog"
            onClick={onClose}
          >
            <X size={14} aria-hidden="true" />
            <span>Close</span>
          </button>
        </div>

        <form className="modal-body" onSubmit={handleCompile}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label htmlFor="paste-capture-name" className="stat-label" style={{ fontSize: 12 }}>
              Session name
            </label>
            <input
              id="paste-capture-name"
              type="text"
              className="text-input"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label htmlFor="paste-capture-body" className="stat-label" style={{ fontSize: 12 }}>
              HAR 1.2 JSON, Copy as fetch, or Copy as cURL (bash)
            </label>
            <textarea
              ref={textareaRef}
              id="paste-capture-body"
              rows={10}
              className="text-input mono"
              style={{ width: '100%', padding: 10, resize: 'vertical', lineHeight: 1.45 }}
              placeholder={`curl 'https://portal.example.com/auth/login' -X POST -H 'Content-Type: application/x-www-form-urlencoded' --data-raw 'user=ops&password=secret'`}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </div>

          {error && (
            <div className="error-banner" role="alert">
              {error}
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn btn-sm" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              disabled={submitting || text.trim().length === 0}
            >
              {submitting ? 'Compiling...' : 'Compile Capture'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
