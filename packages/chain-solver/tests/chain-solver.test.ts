import { describe, expect, it } from 'vitest';
import { parseAndSanitizeHar, type HarArchive } from '@har2flow/har-core';
import { diffDependencyGraphs, solveDependencyGraph } from '../src/index.js';

describe('chain-solver DAG and URL clustering', () => {
  it('reconstructs multi-step cookie + HTML CSRF + path ID + pagination chains', () => {
    const archive: HarArchive = {
      log: {
        entries: [
          {
            startedDateTime: '2026-05-01T09:00:00.000Z',
            request: {
              method: 'POST',
              url: 'https://erp.example.com/auth/login',
              headers: [{ name: 'Content-Type', value: 'application/json' }],
              postData: {
                mimeType: 'application/json',
                text: JSON.stringify({ username: 'ops@erp.example.com', password: 'pw_secret_value' }),
              },
            },
            response: {
              status: 200,
              headers: [
                { name: 'Content-Type', value: 'application/json' },
                { name: 'Set-Cookie', value: 'erp_session=sess_token_994411aa; Path=/; HttpOnly' },
              ],
              content: {
                mimeType: 'application/json',
                text: JSON.stringify({ ok: true, user: { id: 'usr_101', org_id: 'org_8821' } }),
              },
            },
          },
          {
            startedDateTime: '2026-05-01T09:00:01.000Z',
            request: {
              method: 'GET',
              url: 'https://erp.example.com/app/dashboard',
              headers: [{ name: 'Cookie', value: 'erp_session=sess_token_994411aa' }],
            },
            response: {
              status: 200,
              headers: [{ name: 'Content-Type', value: 'text/html' }],
              content: {
                mimeType: 'text/html',
                text: '<html><head><meta name="csrf-token" content="csrf_alpha_7721"></head><body>OK</body></html>',
              },
            },
          },
          {
            startedDateTime: '2026-05-01T09:00:02.000Z',
            request: {
              method: 'GET',
              url: 'https://erp.example.com/api/v2/invoices?org_id=org_8821',
              headers: [{ name: 'Cookie', value: 'erp_session=sess_token_994411aa' }],
            },
            response: {
              status: 200,
              headers: [{ name: 'Content-Type', value: 'application/json' }],
              content: {
                mimeType: 'application/json',
                text: JSON.stringify({
                  items: [{ id: 'inv_9182' }, { id: 'inv_4401' }],
                  next_cursor: 'cur_page_2_xyz',
                }),
              },
            },
          },
          {
            startedDateTime: '2026-05-01T09:00:03.000Z',
            request: {
              method: 'GET',
              url: 'https://erp.example.com/api/v2/invoices?org_id=org_8821&cursor=cur_page_2_xyz',
              headers: [{ name: 'Cookie', value: 'erp_session=sess_token_994411aa' }],
            },
            response: {
              status: 200,
              headers: [{ name: 'Content-Type', value: 'application/json' }],
              content: {
                mimeType: 'application/json',
                text: JSON.stringify({
                  items: [{ id: 'inv_5512' }],
                  next_cursor: null,
                }),
              },
            },
          },
          {
            startedDateTime: '2026-05-01T09:00:04.000Z',
            request: {
              method: 'GET',
              url: 'https://erp.example.com/api/v2/invoices/inv_9182',
              headers: [{ name: 'Cookie', value: 'erp_session=sess_token_994411aa' }],
            },
            response: {
              status: 200,
              headers: [{ name: 'Content-Type', value: 'application/json' }],
              content: { mimeType: 'application/json', text: JSON.stringify({ id: 'inv_9182', amount: 1200 }) },
            },
          },
          {
            startedDateTime: '2026-05-01T09:00:05.000Z',
            request: {
              method: 'GET',
              url: 'https://erp.example.com/api/v2/invoices/inv_4401',
              headers: [{ name: 'Cookie', value: 'erp_session=sess_token_994411aa' }],
            },
            response: {
              status: 200,
              headers: [{ name: 'Content-Type', value: 'application/json' }],
              content: { mimeType: 'application/json', text: JSON.stringify({ id: 'inv_4401', amount: 850 }) },
            },
          },
          {
            startedDateTime: '2026-05-01T09:00:06.000Z',
            request: {
              method: 'POST',
              url: 'https://erp.example.com/api/v2/invoices/inv_9182/export',
              headers: [
                { name: 'Cookie', value: 'erp_session=sess_token_994411aa' },
                { name: 'x-csrf-token', value: 'csrf_alpha_7721' },
                { name: 'Content-Type', value: 'application/json' },
              ],
              postData: {
                mimeType: 'application/json',
                text: JSON.stringify({ org_id: 'org_8821', format: 'pdf' }),
              },
            },
            response: {
              status: 200,
              headers: [{ name: 'Content-Type', value: 'application/json' }],
              content: { mimeType: 'application/json', text: JSON.stringify({ job_id: 'job_901' }) },
            },
          },
        ],
      },
    };

    const sanitized = parseAndSanitizeHar(archive, { salt: 'chain-test-salt' });
    const graph = solveDependencyGraph(sanitized);

    expect(graph.authRootIds).toHaveLength(1);
    expect(graph.csrfHandshakeIds).toHaveLength(1);

    const invoiceDetailCluster = graph.clusters.find(
      (c) => c.method === 'GET' && c.parameterizedPath === '/api/v2/invoices/{invoiceId}',
    );
    expect(invoiceDetailCluster).toBeDefined();
    expect(invoiceDetailCluster!.entryIds).toHaveLength(2);
    expect(invoiceDetailCluster!.pathParams[0]!.observedValues).toEqual(['inv_9182', 'inv_4401']);

    const exportCluster = graph.clusters.find(
      (c) => c.method === 'POST' && c.parameterizedPath === '/api/v2/invoices/{invoiceId}/export',
    );
    expect(exportCluster).toBeDefined();
    expect(exportCluster!.role).toBe('state_mutation');

    const csrfEdge = graph.edges.find(
      (e) => e.tokenKind === 'csrf' && e.targetClusterId === exportCluster!.id,
    );
    expect(csrfEdge).toBeDefined();
    expect(csrfEdge!.sourceLocation).toBe('html_meta');
    expect(csrfEdge!.n8nExpression).toContain('_Extract');

    expect(graph.paginationEdgeIds).toHaveLength(1);
    expect(graph.evaluations.every((ev) => ev.verified)).toBe(true);
  });

  it('collapses 401 -> refresh -> retry duplicates, supports overrides + minimal chain slice, and diffs graphs', () => {
    const archive: HarArchive = {
      log: {
        entries: [
          {
            startedDateTime: '2026-05-01T10:00:00.000Z',
            request: {
              method: 'POST',
              url: 'https://api.saas.io/oauth/token',
              headers: [{ name: 'Content-Type', value: 'application/json' }],
              postData: { mimeType: 'application/json', text: JSON.stringify({ refresh_token: 'rt_old_111' }) },
            },
            response: {
              status: 200,
              headers: [{ name: 'Content-Type', value: 'application/json' }],
              content: { mimeType: 'application/json', text: JSON.stringify({ access_token: 'tok_v1_aaaa' }) },
            },
          },
          {
            startedDateTime: '2026-05-01T10:00:01.000Z',
            request: {
              method: 'GET',
              url: 'https://api.saas.io/api/v1/projects',
              headers: [{ name: 'Authorization', value: 'Bearer tok_expired_000' }],
            },
            response: {
              status: 401,
              headers: [{ name: 'Content-Type', value: 'application/json' }],
              content: { mimeType: 'application/json', text: JSON.stringify({ error: 'expired' }) },
            },
          },
          {
            startedDateTime: '2026-05-01T10:00:02.000Z',
            request: {
              method: 'POST',
              url: 'https://api.saas.io/oauth/token',
              headers: [{ name: 'Content-Type', value: 'application/json' }],
              postData: { mimeType: 'application/json', text: JSON.stringify({ refresh_token: 'rt_old_111' }) },
            },
            response: {
              status: 200,
              headers: [{ name: 'Content-Type', value: 'application/json' }],
              content: { mimeType: 'application/json', text: JSON.stringify({ access_token: 'tok_v2_bbbb' }) },
            },
          },
          {
            startedDateTime: '2026-05-01T10:00:03.000Z',
            request: {
              method: 'GET',
              url: 'https://api.saas.io/api/v1/projects',
              headers: [{ name: 'Authorization', value: 'Bearer tok_v2_bbbb' }],
            },
            response: {
              status: 200,
              headers: [{ name: 'Content-Type', value: 'application/json' }],
              content: { mimeType: 'application/json', text: JSON.stringify({ items: [{ id: 'prj_991' }] }) },
            },
          },
          {
            startedDateTime: '2026-05-01T10:00:04.000Z',
            request: {
              method: 'GET',
              url: 'https://api.saas.io/api/v1/notifications',
              headers: [{ name: 'Authorization', value: 'Bearer tok_v2_bbbb' }],
            },
            response: {
              status: 200,
              headers: [{ name: 'Content-Type', value: 'application/json' }],
              content: { mimeType: 'application/json', text: JSON.stringify({ unread: 2 }) },
            },
          },
        ],
      },
    };

    const sanitized = parseAndSanitizeHar(archive, { salt: 'refresh-test' });
    const full = solveDependencyGraph(sanitized);
    expect(full.hasAutoRefreshFlow).toBe(true);
    expect(full.skipped401Count).toBe(1);

    const projectsCluster = full.clusters.find((c) => c.parameterizedPath === '/api/v1/projects')!;
    const sliced = solveDependencyGraph(sanitized, {
      onlyTargetClusterId: projectsCluster.id,
      stepNameOverrides: { [projectsCluster.id]: 'Fetch_Projects' },
    });
    expect(sliced.clusters.some((c) => c.parameterizedPath === '/api/v1/notifications')).toBe(false);
    expect(sliced.clusters.some((c) => c.stepName === 'Fetch_Projects')).toBe(true);

    const diff = diffDependencyGraphs(full, sliced);
    expect(diff.removedEndpoints).toContain('GET /api/v1/notifications');
  });
});
