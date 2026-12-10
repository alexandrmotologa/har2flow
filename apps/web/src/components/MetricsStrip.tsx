'use client';

import type { HarFilterConfig } from '@har2flow/har-core';
import type { CompiledHarProject } from '@har2flow/emitters';
import { Filter, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { useState } from 'react';

interface MetricsStripProps {
  compiled: CompiledHarProject;
  config: HarFilterConfig;
  onUpdateConfig: (next: Partial<HarFilterConfig>) => void;
  onOpenSecurityAudit: () => void;
  onOpenNoiseInspector: () => void;
}

export function MetricsStrip({
  compiled,
  config,
  onUpdateConfig,
  onOpenSecurityAudit,
  onOpenNoiseInspector,
}: MetricsStripProps) {
  const [excludeInput, setExcludeInput] = useState('');
  const { stats } = compiled.pipeline;
  const auditOk = compiled.securityAudit.passed;

  const addExcludeDomain = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = excludeInput.trim().toLowerCase();
    if (!cleaned) return;
    if (!config.excludeDomains.includes(cleaned)) {
      onUpdateConfig({ excludeDomains: [...config.excludeDomains, cleaned] });
    }
    setExcludeInput('');
  };

  return (
    <section className="metrics-panel" aria-label="Compression and filter controls">
      <div className="metrics-row">
        <div className="stat-cluster tabular">
          <div className="stat-item">
            <span className="stat-label">Raw Traffic</span>
            <span className="stat-value">{stats.rawCount} requests</span>
          </div>
          <div className="stat-item">
            <span className="stat-label">Active Endpoints</span>
            <span className="stat-value stat-value-accent">
              {compiled.graph.clusters.length}/{compiled.graph.allClusters.length} routes ({stats.retainedCount} hits)
            </span>
          </div>
          <div className="stat-item">
            <span className="stat-label">Noise Stripped</span>
            <span className="stat-value">{stats.compressionRatio}% ({stats.strippedCount})</span>
          </div>
          <div className="stat-item">
            <span className="stat-label">Secrets Masked</span>
            <span className="stat-value">
              {stats.secretsRedactedCount} ({stats.uniqueSecretsCount} salted hashes)
            </span>
          </div>
          <div className="stat-item">
            <span className="stat-label">Dependency Edges</span>
            <span className="stat-value">{compiled.graph.edges.length} linked</span>
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {compiled.graph.skipped401Count > 0 && (
            <span className="role-pill tabular">
              {compiled.graph.skipped401Count}x 401 refresh collapsed
            </span>
          )}
          <button
            type="button"
            className="btn btn-sm"
            onClick={onOpenNoiseInspector}
          >
            <Filter size={14} aria-hidden="true" />
            <span>Inspect Stripped ({stats.strippedCount})</span>
          </button>
          <button
            type="button"
            className={`btn btn-sm ${auditOk ? 'btn-active' : ''}`}
            onClick={onOpenSecurityAudit}
          >
            {auditOk ? (
              <ShieldCheck size={15} aria-hidden="true" />
            ) : (
              <ShieldAlert size={15} aria-hidden="true" />
            )}
            <span>
              Security Audit ({compiled.securityAudit.checks.filter((c) => c.passed).length}/
              {compiled.securityAudit.checks.length})
            </span>
          </button>
        </div>
      </div>

      <div className="filter-bar">
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={config.keepHtmlCsrf}
            onChange={(e) => onUpdateConfig({ keepHtmlCsrf: e.target.checked })}
          />
          <span>Extract HTML CSRF</span>
        </label>

        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={config.keepGraphql}
            onChange={(e) => onUpdateConfig({ keepGraphql: e.target.checked })}
          />
          <span>Split GraphQL Ops</span>
        </label>

        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={config.keepOptions}
            onChange={(e) => onUpdateConfig({ keepOptions: e.target.checked })}
          />
          <span>Keep OPTIONS</span>
        </label>

        <form className="domain-filter-form" onSubmit={addExcludeDomain}>
          <label htmlFor="exclude-domain-input" className="stat-label" style={{ fontSize: 12 }}>
            Exclude domain
          </label>
          <input
            id="exclude-domain-input"
            type="text"
            className="text-input"
            placeholder="metrics.internal.com"
            value={excludeInput}
            onChange={(e) => setExcludeInput(e.target.value)}
          />
          <button type="submit" className="btn btn-sm">
            Exclude
          </button>
          {config.excludeDomains.map((dom) => (
            <button
              key={dom}
              type="button"
              className="btn btn-sm"
              aria-label={`Remove excluded domain ${dom}`}
              onClick={() =>
                onUpdateConfig({
                  excludeDomains: config.excludeDomains.filter((d) => d !== dom),
                })
              }
            >
              <span>-{dom}</span>
              <X size={12} aria-hidden="true" />
            </button>
          ))}
          {(config.forceIncludeDomains ?? []).map((dom) => (
            <button
              key={dom}
              type="button"
              className="btn btn-sm btn-active"
              aria-label={`Remove restored domain ${dom}`}
              onClick={() =>
                onUpdateConfig({
                  forceIncludeDomains: (config.forceIncludeDomains ?? []).filter((d) => d !== dom),
                })
              }
            >
              <span>+{dom}</span>
              <X size={12} aria-hidden="true" />
            </button>
          ))}
        </form>
      </div>
    </section>
  );
}
