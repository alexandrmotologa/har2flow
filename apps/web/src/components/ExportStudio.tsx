'use client';

import type { CompiledHarProject, McpServerBundle } from '@har2flow/emitters';
import { zipSync, strToU8 } from 'fflate';
import { Check, Copy, Download } from 'lucide-react';
import { useState } from 'react';

interface ExportStudioProps {
  compiled: CompiledHarProject;
}

type ExportTab = 'n8n' | 'mcp' | 'openapi' | 'zod' | 'curl' | 'config';
type McpFileKey = keyof McpServerBundle['files'];

const MCP_FILE_KEYS: McpFileKey[] = [
  'server.ts',
  'schemas.ts',
  'server.test.ts',
  'package.json',
  'tsconfig.json',
  '.env.example',
];

function triggerDownload(filename: string, content: string | Uint8Array, mime: string): void {
  const blobPart: BlobPart =
    typeof content === 'string' ? content : Uint8Array.from(content);
  const blob = new Blob([blobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function ExportStudio({ compiled }: ExportStudioProps) {
  const [activeTab, setActiveTab] = useState<ExportTab>('n8n');
  const [mcpFile, setMcpFile] = useState<McpFileKey>('server.ts');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const activeContent = (() => {
    switch (activeTab) {
      case 'n8n':
        return compiled.n8nJson;
      case 'mcp':
        return compiled.mcpBundle.files[mcpFile];
      case 'openapi':
        return compiled.spec.openApiYaml;
      case 'zod':
        return compiled.spec.zodFileContent;
      case 'curl':
        return compiled.curlReplayScript;
      case 'config':
        return JSON.stringify(compiled.pipeline.config, null, 2);
    }
  })();

  const handleCopy = async (textToCopy = activeContent, key = `${activeTab}:${mcpFile}`) => {
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleDownloadActive = () => {
    if (activeTab === 'n8n') {
      triggerDownload('workflow.n8n.json', `${compiled.n8nJson}\n`, 'application/json');
    } else if (activeTab === 'mcp') {
      const zipped = zipSync({
        'server.ts': strToU8(compiled.mcpBundle.files['server.ts']),
        'schemas.ts': strToU8(compiled.mcpBundle.files['schemas.ts']),
        'server.test.ts': strToU8(compiled.mcpBundle.files['server.test.ts']),
        'package.json': strToU8(compiled.mcpBundle.files['package.json']),
        'tsconfig.json': strToU8(compiled.mcpBundle.files['tsconfig.json']),
        '.env.example': strToU8(compiled.mcpBundle.files['.env.example']),
        'claude_desktop_config.json': strToU8(`${compiled.mcpBundle.claudeMcpConfigJson}\n`),
      });
      triggerDownload(`${compiled.mcpBundle.packageName}.zip`, zipped, 'application/zip');
    } else if (activeTab === 'openapi') {
      triggerDownload('openapi.yaml', compiled.spec.openApiYaml, 'text/yaml');
    } else if (activeTab === 'zod') {
      triggerDownload('schemas.zod.ts', compiled.spec.zodFileContent, 'text/typescript');
    } else if (activeTab === 'curl') {
      triggerDownload('replay.sh', compiled.curlReplayScript, 'text/x-shellscript');
    } else {
      triggerDownload(
        'har2flow.config.json',
        `${JSON.stringify(compiled.pipeline.config, null, 2)}\n`,
        'application/json',
      );
    }
  };

  const isCopied = copiedKey === `${activeTab}:${mcpFile}`;
  const isClaudeCopied = copiedKey === 'claude-config';

  return (
    <section className="panel" aria-label="Compiled output exports">
      <div className="panel-header">
        <div className="tab-strip" role="tablist" aria-label="Export targets">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'n8n'}
            className={`btn btn-sm ${activeTab === 'n8n' ? 'btn-active' : ''}`}
            onClick={() => setActiveTab('n8n')}
          >
            n8n Workflow JSON
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'mcp'}
            className={`btn btn-sm ${activeTab === 'mcp' ? 'btn-active' : ''}`}
            onClick={() => setActiveTab('mcp')}
          >
            MCP Server ({compiled.mcpBundle.toolNames.length} tools)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'openapi'}
            className={`btn btn-sm ${activeTab === 'openapi' ? 'btn-active' : ''}`}
            onClick={() => setActiveTab('openapi')}
          >
            OpenAPI 3.1
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'zod'}
            className={`btn btn-sm ${activeTab === 'zod' ? 'btn-active' : ''}`}
            onClick={() => setActiveTab('zod')}
          >
            Zod Schemas
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'curl'}
            className={`btn btn-sm ${activeTab === 'curl' ? 'btn-active' : ''}`}
            onClick={() => setActiveTab('curl')}
          >
            cURL Chain
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'config'}
            className={`btn btn-sm ${activeTab === 'config' ? 'btn-active' : ''}`}
            onClick={() => setActiveTab('config')}
          >
            CLI Config
          </button>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          <button type="button" className="btn btn-sm" onClick={() => handleCopy()}>
            {isCopied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
            <span>{isCopied ? 'Copied' : 'Copy'}</span>
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={handleDownloadActive}>
            <Download size={13} aria-hidden="true" />
            <span>{activeTab === 'mcp' ? 'Download MCP ZIP' : 'Download'}</span>
          </button>
        </div>
      </div>

      <div className="panel-body">
        {activeTab === 'mcp' && (
          <div
            className="tab-strip"
            role="tablist"
            aria-label="MCP bundle files"
            style={{ marginBottom: 10 }}
          >
            {MCP_FILE_KEYS.map((fileKey) => (
              <button
                key={fileKey}
                type="button"
                role="tab"
                aria-selected={mcpFile === fileKey}
                className={`btn btn-sm mono ${mcpFile === fileKey ? 'btn-active' : ''}`}
                onClick={() => setMcpFile(fileKey)}
              >
                {fileKey}
              </button>
            ))}
          </div>
        )}

        <pre className="code-block" tabIndex={0} aria-label="Generated export output">
          {activeContent}
        </pre>

        {activeTab === 'mcp' && (
          <div className="eval-box" style={{ marginTop: 12 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>
                Claude Desktop / Cursor MCP Config (claude_desktop_config.json)
              </span>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => handleCopy(compiled.mcpBundle.claudeMcpConfigJson, 'claude-config')}
              >
                {isClaudeCopied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                <span>{isClaudeCopied ? 'Copied Config' : 'Copy MCP Config'}</span>
              </button>
            </div>
            <pre className="code-block" style={{ maxHeight: 160 }} tabIndex={0} aria-label="Claude Desktop MCP JSON snippet">
              {compiled.mcpBundle.claudeMcpConfigJson}
            </pre>
          </div>
        )}
      </div>
    </section>
  );
}
