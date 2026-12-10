'use client';

import type { CompiledHarProject } from '@har2flow/emitters';
import { CheckCircle2, X, XCircle } from 'lucide-react';
import { useEffect, useRef } from 'react';

interface SecurityAuditDrawerProps {
  open: boolean;
  compiled: CompiledHarProject;
  onClose: () => void;
}

export function SecurityAuditDrawer({
  open,
  compiled,
  onClose,
}: SecurityAuditDrawerProps) {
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
        aria-labelledby="security-audit-title"
      >
        <div className="panel-header">
          <h2 id="security-audit-title" className="panel-title">
            Security Gate &amp; Salted-Hash Redaction Audit
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="btn btn-sm"
            aria-label="Close audit dialog"
            onClick={onClose}
          >
            <X size={14} aria-hidden="true" />
            <span>Close</span>
          </button>
        </div>

        <div className="modal-body">
          <div>
            <div className="stat-label" style={{ marginBottom: 6 }}>
              Zero-Leak &amp; n8n Structural Verification (Session Salt Hash: {compiled.pipeline.saltFingerprint})
            </div>
            <div style={{ display: 'grid', gap: 6 }}>
              {compiled.securityAudit.checks.map((check) => (
                <div
                  key={check.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    padding: '8px 10px',
                    borderRadius: '6px',
                    border: '1px solid var(--color-border)',
                    background: 'var(--color-muted)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {check.passed ? (
                      <CheckCircle2 size={16} color="#22c55e" aria-hidden="true" />
                    ) : (
                      <XCircle size={16} color="#ef4444" aria-hidden="true" />
                    )}
                    <span style={{ fontWeight: 500 }}>{check.label}</span>
                  </div>
                  <span style={{ fontSize: 12, color: 'var(--color-muted-foreground)' }}>
                    {check.detail}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div>
            <div className="stat-label" style={{ marginBottom: 6 }}>
              Masked Secrets &amp; Salted Fingerprints ({compiled.pipeline.secrets.length} occurrences)
            </div>
            <div className="audit-table-wrap">
              <table className="audit-table">
                <thead>
                  <tr>
                    <th>Kind</th>
                    <th>Location</th>
                    <th>Key</th>
                    <th>Env Placeholder</th>
                    <th>Salted Fingerprint</th>
                    <th>Masked Preview</th>
                  </tr>
                </thead>
                <tbody>
                  {compiled.pipeline.secrets.map((sec) => (
                    <tr key={sec.id}>
                      <td className="mono">{sec.kind}</td>
                      <td className="mono">{sec.location}</td>
                      <td className="mono">{sec.keyName}</td>
                      <td className="mono" style={{ color: '#86efac' }}>
                        {`{{$env.${sec.envVarName}}}`}
                      </td>
                      <td className="mono">{sec.fingerprint}</td>
                      <td className="mono">{sec.maskedPreview}</td>
                    </tr>
                  ))}
                  {compiled.pipeline.secrets.length === 0 && (
                    <tr>
                      <td colSpan={6} style={{ color: 'var(--color-muted-foreground)' }}>
                        No sensitive credentials or PII detected in retained API entries.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
