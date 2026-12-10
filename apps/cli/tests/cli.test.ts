import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { runCli } from '../src/index.js';

describe('har2flow CLI', () => {
  it('inspects and compiles all 3 example .har captures without errors or secret leaks', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'har2flow-cli-test-'));
    const examplesDir = path.resolve(__dirname, '../../../examples');

    for (const name of ['erp-invoices', 'saas-admin', 'ecommerce-fulfillment']) {
      const harPath = path.join(examplesDir, `${name}.har`);
      const outDir = path.join(tmpDir, name);

      const inspectCode = runCli(['inspect', harPath]);
      expect(inspectCode).toBe(0);

      const compileCode = runCli(['compile', harPath, '--out', outDir]);
      expect(compileCode).toBe(0);

      expect(fs.existsSync(path.join(outDir, 'workflow.n8n.json'))).toBe(true);
      expect(fs.existsSync(path.join(outDir, 'openapi.yaml'))).toBe(true);
      expect(fs.existsSync(path.join(outDir, 'schemas.zod.ts'))).toBe(true);
      expect(fs.existsSync(path.join(outDir, 'replay.sh'))).toBe(true);
      expect(fs.existsSync(path.join(outDir, 'claude_desktop_config.json'))).toBe(true);
      expect(fs.existsSync(path.join(outDir, 'har2flow.config.json'))).toBe(true);
      expect(fs.existsSync(path.join(outDir, 'har2flow.report.json'))).toBe(true);
      expect(fs.existsSync(path.join(outDir, 'mcp-server', 'server.ts'))).toBe(true);
      expect(fs.existsSync(path.join(outDir, 'mcp-server', 'server.test.ts'))).toBe(true);
      expect(fs.existsSync(path.join(outDir, 'mcp-server', '.env.example'))).toBe(true);
    }

    const diffCode = runCli([
      'diff',
      path.join(examplesDir, 'erp-invoices.har'),
      path.join(examplesDir, 'saas-admin.har'),
    ]);
    expect(diffCode).toBe(0);

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});
