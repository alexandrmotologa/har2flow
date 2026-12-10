import { describe, expect, it } from 'vitest';
import { parseAndSanitizeHar, type HarArchive } from '@har2flow/har-core';
import { solveDependencyGraph } from '@har2flow/chain-solver';
import { inferApiSchemas, inferJoinedSchema, renderZodNode } from '../src/index.js';

describe('schema-inferrer lattice & Zod/OpenAPI output', () => {
  it('merges samples into optional, nullable, uuid, datetime, and enum Zod types', () => {
    const joined = inferJoinedSchema([
      {
        id: '550e8400-e29b-41d4-a716-446655440000',
        status: 'PAID',
        amount: 100,
        createdAt: '2026-05-01T10:00:00Z',
        note: null,
      },
      {
        id: '550e8400-e29b-41d4-a716-446655440001',
        status: 'PENDING',
        amount: 42.5,
        createdAt: '2026-05-02T12:30:00Z',
        note: 'manual wire',
        approvedBy: 'usr_901',
      },
    ]);

    expect(joined).not.toBeNull();
    const zod = renderZodNode(joined!, 0, 2);
    expect(zod).toContain('id: z.string().uuid()');
    expect(zod).toContain('status: z.enum(["PAID", "PENDING"])');
    expect(zod).toContain('amount: z.number()');
    expect(zod).toContain('createdAt: z.string().datetime()');
    expect(zod).toContain('note: z.string().nullable()');
    expect(zod).toContain('approvedBy: z.string().optional()');
  });

  it('produces valid OpenAPI 3.1.0 YAML and Zod file from solved dependency graph', () => {
    const archive: HarArchive = {
      log: {
        entries: [
          {
            startedDateTime: '2026-05-01T08:00:00.000Z',
            request: {
              method: 'POST',
              url: 'https://saas.example.com/oauth/token',
              headers: [{ name: 'Content-Type', value: 'application/json' }],
              postData: {
                mimeType: 'application/json',
                text: JSON.stringify({ grant_type: 'password', client_secret: 'sec_991122' }),
              },
            },
            response: {
              status: 200,
              headers: [{ name: 'Content-Type', value: 'application/json' }],
              content: {
                mimeType: 'application/json',
                text: JSON.stringify({ access_token: 'tok_alpha_9988', expires_in: 3600 }),
              },
            },
          },
          {
            startedDateTime: '2026-05-01T08:00:01.000Z',
            request: {
              method: 'GET',
              url: 'https://saas.example.com/api/v2/workspaces/ws_101',
              headers: [{ name: 'Authorization', value: 'Bearer tok_alpha_9988' }],
            },
            response: {
              status: 200,
              headers: [{ name: 'Content-Type', value: 'application/json' }],
              content: {
                mimeType: 'application/json',
                text: JSON.stringify({ id: 'ws_101', plan: 'enterprise', seats: 25 }),
              },
            },
          },
        ],
      },
    };

    const sanitized = parseAndSanitizeHar(archive, { salt: 'schema-test' });
    const graph = solveDependencyGraph(sanitized);
    const spec = inferApiSchemas(sanitized, graph);

    expect(spec.openApiObject.openapi).toBe('3.1.0');
    expect(spec.openApiYaml).toContain('openapi: "3.1.0"');
    expect(spec.openApiYaml).toContain('/api/v2/workspaces/{workspaceId}');
    expect(spec.securitySchemes.some((s) => s.id === 'bearerAuth')).toBe(true);
    expect(spec.zodFileContent).toContain("import { z } from 'zod';");
    expect(spec.zodFileContent).toContain('ResponseSchema');
  });
});
