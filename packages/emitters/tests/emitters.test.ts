import { describe, expect, it } from 'vitest';
import ts from 'typescript';
import type { HarArchive } from '@har2flow/har-core';
import { compileHarProject } from '../src/index.js';

describe('emitters n8n + MCP + security audit', () => {
  it('compiles a multi-step portal HAR into valid n8n JSON, runnable MCP TS, and passes zero-leak gate', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c3JfNDIifQ.sig9876543210';
    const archive: HarArchive = {
      log: {
        entries: [
          {
            startedDateTime: '2026-05-01T12:00:00.000Z',
            request: {
              method: 'POST',
              url: 'https://portal.vendor.io/auth/login',
              headers: [{ name: 'Content-Type', value: 'application/json' }],
              postData: {
                mimeType: 'application/json',
                text: JSON.stringify({ email: 'admin@vendor.io', password: 'SecretLoginPass99!' }),
              },
            },
            response: {
              status: 200,
              headers: [
                { name: 'Content-Type', value: 'application/json' },
                { name: 'Set-Cookie', value: 'portal_sid=sid_8812xyz; Path=/; HttpOnly' },
              ],
              content: {
                mimeType: 'application/json',
                text: JSON.stringify({ access_token: jwt, org_id: 'org_771' }),
              },
            },
          },
          {
            startedDateTime: '2026-05-01T12:00:01.000Z',
            request: {
              method: 'GET',
              url: 'https://portal.vendor.io/app/dashboard',
              headers: [{ name: 'Cookie', value: 'portal_sid=sid_8812xyz' }],
            },
            response: {
              status: 200,
              headers: [{ name: 'Content-Type', value: 'text/html' }],
              content: {
                mimeType: 'text/html',
                text: '<html><head><meta name="csrf-token" content="csrf_tok_665544"></head></html>',
              },
            },
          },
          {
            startedDateTime: '2026-05-01T12:00:02.000Z',
            request: {
              method: 'GET',
              url: 'https://portal.vendor.io/api/v1/invoices/inv_9182',
              headers: [
                { name: 'Authorization', value: `Bearer ${jwt}` },
                { name: 'Cookie', value: 'portal_sid=sid_8812xyz' },
              ],
            },
            response: {
              status: 200,
              headers: [{ name: 'Content-Type', value: 'application/json' }],
              content: {
                mimeType: 'application/json',
                text: JSON.stringify({ id: 'inv_9182', status: 'OPEN', total: 299.95 }),
              },
            },
          },
          {
            startedDateTime: '2026-05-01T12:00:03.000Z',
            request: {
              method: 'POST',
              url: 'https://portal.vendor.io/api/v1/invoices/inv_9182/export',
              headers: [
                { name: 'Authorization', value: `Bearer ${jwt}` },
                { name: 'Cookie', value: 'portal_sid=sid_8812xyz' },
                { name: 'x-csrf-token', value: 'csrf_tok_665544' },
                { name: 'Content-Type', value: 'application/json' },
              ],
              postData: {
                mimeType: 'application/json',
                text: JSON.stringify({ org_id: 'org_771', format: 'csv' }),
              },
            },
            response: {
              status: 201,
              headers: [{ name: 'Content-Type', value: 'application/json' }],
              content: {
                mimeType: 'application/json',
                text: JSON.stringify({ exportId: 'exp_101', ready: true }),
              },
            },
          },
        ],
      },
    };

    const compiled = compileHarProject(archive, { salt: 'emit-test-salt' });

    expect(compiled.securityAudit.passed).toBe(true);
    expect(compiled.n8nWorkflow.nodes.some((n) => n.name.endsWith('_Extract'))).toBe(true);
    expect(compiled.n8nWorkflow.nodes.some((n) => n.name === 'Mutation_Error_Handler')).toBe(true);
    expect(compiled.n8nJson).not.toContain(jwt);
    expect(compiled.n8nJson).not.toContain('admin@vendor.io');
    expect(compiled.n8nJson).not.toContain('SecretLoginPass99!');
    expect(compiled.n8nJson).not.toContain('csrf_tok_665544');

    // Verify generated MCP server TypeScript has zero syntax errors
    const serverSource = compiled.mcpBundle.files['server.ts'];
    const schemasSource = compiled.mcpBundle.files['schemas.ts'];
    const serverAst = ts.createSourceFile('server.ts', serverSource, ts.ScriptTarget.ES2022, true);
    const schemasAst = ts.createSourceFile('schemas.ts', schemasSource, ts.ScriptTarget.ES2022, true);
    expect((serverAst as unknown as { parseDiagnostics?: unknown[] }).parseDiagnostics ?? []).toHaveLength(0);
    expect((schemasAst as unknown as { parseDiagnostics?: unknown[] }).parseDiagnostics ?? []).toHaveLength(0);
    expect(compiled.mcpBundle.toolNames).toContain('refresh_portal_session');
    expect(compiled.mcpBundle.toolNames.length).toBeGreaterThanOrEqual(3);
    expect(compiled.mcpBundle.files['server.test.ts']).toContain('describe(');
    expect(compiled.mcpBundle.claudeMcpConfigJson).toContain('mcpServers');
    expect(compiled.curlReplayScript).toContain('#!/usr/bin/env bash');
  });

  it('emits form-urlencoded body params and n8n pagination options when detected', () => {
    const archive: HarArchive = {
      log: {
        entries: [
          {
            startedDateTime: '2026-05-01T12:00:00.000Z',
            request: {
              method: 'POST',
              url: 'https://legacy.erp.test/login',
              headers: [{ name: 'Content-Type', value: 'application/x-www-form-urlencoded' }],
              postData: {
                mimeType: 'application/x-www-form-urlencoded',
                text: 'username=ops&password=FormSecretPassword9',
              },
            },
            response: {
              status: 200,
              headers: [
                { name: 'Content-Type', value: 'application/json' },
                { name: 'Set-Cookie', value: 'sid=sess_form_8812; Path=/; HttpOnly' },
              ],
              content: { mimeType: 'application/json', text: JSON.stringify({ ok: true }) },
            },
          },
          {
            startedDateTime: '2026-05-01T12:00:01.000Z',
            request: {
              method: 'GET',
              url: 'https://legacy.erp.test/api/items?limit=50',
              headers: [{ name: 'Cookie', value: 'sid=sess_form_8812' }],
            },
            response: {
              status: 200,
              headers: [{ name: 'Content-Type', value: 'application/json' }],
              content: {
                mimeType: 'application/json',
                text: JSON.stringify({ items: [{ id: 'itm_1' }], next_cursor: 'cur_page_2_881' }),
              },
            },
          },
          {
            startedDateTime: '2026-05-01T12:00:02.000Z',
            request: {
              method: 'GET',
              url: 'https://legacy.erp.test/api/items?limit=50&cursor=cur_page_2_881',
              headers: [{ name: 'Cookie', value: 'sid=sess_form_8812' }],
            },
            response: {
              status: 200,
              headers: [{ name: 'Content-Type', value: 'application/json' }],
              content: { mimeType: 'application/json', text: JSON.stringify({ items: [], next_cursor: null }) },
            },
          },
        ],
      },
    };

    const compiled = compileHarProject(archive, { salt: 'form-pag-test' });
    const loginNode = compiled.n8nWorkflow.nodes.find((n) => n.name.includes('Login'));
    const itemsNode = compiled.n8nWorkflow.nodes.find((n) => n.name.includes('Items'));
    expect(loginNode?.parameters.contentType).toBe('form-urlencoded');
    expect((itemsNode?.parameters.options as Record<string, unknown>)?.pagination).toBeDefined();
    expect(compiled.mcpBundle.files['server.ts']).toContain('application/x-www-form-urlencoded');
  });
});
