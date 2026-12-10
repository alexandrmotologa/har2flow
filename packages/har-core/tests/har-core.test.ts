import { describe, expect, it } from 'vitest';
import {
  extractHtmlCsrfTokens,
  parseAndSanitizeHar,
  parseClipboardCaptureToHar,
  saltedFingerprint,
  sha256Hex,
  shannonEntropy,
  type HarArchive,
} from '../src/index.js';

describe('har-core sha256 & salted fingerprints', () => {
  it('computes standard NIST SHA-256 vector', () => {
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('produces identical fingerprints for equal secrets under same salt and differs across salts', () => {
    const a1 = saltedFingerprint('tok_live_abc123', 'salt-one');
    const a2 = saltedFingerprint('tok_live_abc123', 'salt-one');
    const b1 = saltedFingerprint('tok_live_abc123', 'salt-two');
    expect(a1).toBe(a2);
    expect(a1).not.toBe(b1);
    expect(a1.startsWith('fp_')).toBe(true);
  });

  it('measures Shannon entropy accurately', () => {
    expect(shannonEntropy('aaaaaa')).toBe(0);
    expect(shannonEntropy('aB9$kL2!pQ7z')).toBeGreaterThan(3.2);
  });
});

describe('har-core HTML CSRF extraction', () => {
  it('extracts meta and hidden input CSRF tokens with salted fingerprints', () => {
    const html = `
      <html>
        <head><meta name="csrf-token" content="csrf_991a8b77cc"></head>
        <body><form><input type="hidden" name="_token" value="form_tok_88412aa"></form></body>
      </html>
    `;
    const res = extractHtmlCsrfTokens(html, 'test-salt', 'entry_1');
    expect(res.tokens).toHaveLength(2);
    expect(res.tokens[0]?.selector).toBe('meta[name="csrf-token"]');
    expect(res.tokens[0]?.fingerprint).toBe(saltedFingerprint('csrf_991a8b77cc', 'test-salt'));
    expect(res.tokens[1]?.selector).toBe('input[name="_token"]');
    expect(res.secrets).toHaveLength(2);
  });
});

describe('har-core noise compression & secret redaction', () => {
  it('achieves >=95% noise stripping and preserves cross-request token fingerprints without leaking plaintext', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c3JfOTkifQ.sig1234567890';
    const entries: HarArchive['log']['entries'] = [];

    // 96 noisy static/tracker requests
    for (let i = 0; i < 40; i += 1) {
      entries.push({
        startedDateTime: `2026-05-01T10:00:0${i % 9}.000Z`,
        request: { method: 'GET', url: `https://cdn.erp.local/assets/chunk_${i}.js` },
        response: { status: 200, content: { mimeType: 'application/javascript', text: 'console.log(1);' } },
      });
    }
    for (let i = 0; i < 36; i += 1) {
      entries.push({
        startedDateTime: `2026-05-01T10:00:1${i % 9}.000Z`,
        request: { method: 'GET', url: `https://cdn.erp.local/img/icon_${i}.png` },
        response: { status: 200, content: { mimeType: 'image/png', text: '' } },
      });
    }
    for (let i = 0; i < 20; i += 1) {
      entries.push({
        startedDateTime: `2026-05-01T10:00:2${i % 9}.000Z`,
        request: { method: 'POST', url: 'https://www.google-analytics.com/g/collect?v=2' },
        response: { status: 204, content: { mimeType: 'text/plain', text: '' } },
      });
    }

    // 2 meaningful API requests linked by JWT + session cookie
    entries.push({
      startedDateTime: '2026-05-01T10:01:00.000Z',
      request: {
        method: 'POST',
        url: 'https://erp.example.com/api/auth/login',
        headers: [{ name: 'Content-Type', value: 'application/json' }],
        postData: {
          mimeType: 'application/json',
          text: JSON.stringify({ email: 'alice@example.com', password: 'SuperSecretPassword!1' }),
        },
      },
      response: {
        status: 200,
        headers: [
          { name: 'Content-Type', value: 'application/json' },
          { name: 'Set-Cookie', value: 'erp_sid=sess_8812abcdef99; Path=/; HttpOnly' },
        ],
        content: {
          mimeType: 'application/json',
          text: JSON.stringify({ access_token: jwt, org_id: 'org_4092' }),
        },
      },
    });

    entries.push({
      startedDateTime: '2026-05-01T10:01:02.000Z',
      request: {
        method: 'GET',
        url: 'https://erp.example.com/api/v1/invoices?org_id=org_4092',
        headers: [
          { name: 'Authorization', value: `Bearer ${jwt}` },
          { name: 'Cookie', value: 'erp_sid=sess_8812abcdef99' },
        ],
      },
      response: {
        status: 200,
        headers: [{ name: 'Content-Type', value: 'application/json' }],
        content: {
          mimeType: 'application/json',
          text: JSON.stringify({ items: [{ id: 'inv_9182', total: 420.5 }] }),
        },
      },
    });

    const result = parseAndSanitizeHar({ log: { entries } }, { salt: 'fixed-salt-for-test' });
    expect(result.stats.rawCount).toBe(98);
    expect(result.stats.retainedCount).toBe(2);
    expect(result.stats.compressionRatio).toBeGreaterThanOrEqual(95);

    const serialized = JSON.stringify(result.entries);
    expect(serialized).not.toContain(jwt);
    expect(serialized).not.toContain('SuperSecretPassword!1');
    expect(serialized).not.toContain('alice@example.com');
    expect(serialized).not.toContain('sess_8812abcdef99');

    const loginEntry = result.entries[0]!;
    const invoicesEntry = result.entries[1]!;

    const producedJwt = loginEntry.producedTokens.find((t) => t.keyName === 'access_token');
    const consumedJwt = invoicesEntry.consumedTokens.find((t) => t.keyName === 'Authorization');
    expect(producedJwt).toBeDefined();
    expect(consumedJwt).toBeDefined();
    expect(producedJwt!.fingerprint).toBe(consumedJwt!.fingerprint);

    const producedCookie = loginEntry.producedTokens.find((t) => t.keyName === 'erp_sid');
    const consumedCookie = invoicesEntry.consumedTokens.find((t) => t.keyName === 'erp_sid');
    expect(producedCookie!.fingerprint).toBe(consumedCookie!.fingerprint);
  });

  it('detects GraphQL operationName and operationType', () => {
    const archive: HarArchive = {
      log: {
        entries: [
          {
            startedDateTime: '2026-05-01T10:00:00.000Z',
            request: {
              method: 'POST',
              url: 'https://app.example.com/graphql',
              headers: [{ name: 'Content-Type', value: 'application/json' }],
              postData: {
                mimeType: 'application/json',
                text: JSON.stringify({
                  operationName: 'ApproveInvoice',
                  query: 'mutation ApproveInvoice($id: ID!) { approveInvoice(id: $id) { status } }',
                  variables: { id: 'inv_551' },
                }),
              },
            },
            response: {
              status: 200,
              headers: [{ name: 'Content-Type', value: 'application/json' }],
              content: {
                mimeType: 'application/json',
                text: JSON.stringify({ data: { approveInvoice: { status: 'APPROVED' } } }),
              },
            },
          },
        ],
      },
    };

    const result = parseAndSanitizeHar(archive);
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0]!.graphql).toEqual({
      operationName: 'ApproveInvoice',
      operationType: 'mutation',
      variables: { id: 'inv_551' },
    });
  });

  it('parses DevTools cURL and fetch() snippets into valid HAR archives and detects form-urlencoded encoding', () => {
    const curlSnippet = `curl 'https://legacy.erp.local/login' -X POST -H 'Content-Type: application/x-www-form-urlencoded' --data-raw 'username=ops&password=SecretValue123'`;
    const fromCurl = parseClipboardCaptureToHar(curlSnippet);
    expect(fromCurl.log.entries).toHaveLength(1);
    const parsedCurl = parseAndSanitizeHar(fromCurl, { salt: 'curl-salt' });
    expect(parsedCurl.entries[0]!.requestBodyEncoding).toBe('form-urlencoded');
    expect(JSON.stringify(parsedCurl.entries[0]!.requestBody)).not.toContain('SecretValue123');

    const fetchSnippet = `fetch("https://api.app.io/v1/orders", { "method": "POST", "headers": { "authorization": "Bearer tok_abc_123456" }, "body": "{\\"item\\":\\"box\\"}" });`;
    const fromFetch = parseClipboardCaptureToHar(fetchSnippet);
    expect(fromFetch.log.entries).toHaveLength(1);
    expect(fromFetch.log.entries[0]!.request.method).toBe('POST');
  });
});
