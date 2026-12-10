import type { HarArchive, HarEntry, HarNameValue } from './types.js';

function tokenizeShellCommand(cmd: string): string[] {
  const normalized = cmd.replace(/\\\r?\n/g, ' ');
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let i = 0;

  while (i < normalized.length) {
    const ch = normalized[i]!;
    if (quote === "'") {
      if (ch === "'") {
        quote = null;
      } else {
        current += ch;
      }
    } else if (quote === '"') {
      if (ch === '\\' && i + 1 < normalized.length) {
        current += normalized[i + 1]!;
        i += 1;
      } else if (ch === '"') {
        quote = null;
      } else {
        current += ch;
      }
    } else {
      if (ch === "'" || ch === '"') {
        quote = ch;
      } else if (/\s/.test(ch)) {
        if (current.length > 0) {
          tokens.push(current);
          current = '';
        }
      } else if (ch === '\\' && i + 1 < normalized.length) {
        current += normalized[i + 1]!;
        i += 1;
      } else {
        current += ch;
      }
    }
    i += 1;
  }
  if (current.length > 0) tokens.push(current);
  return tokens;
}

function parseSingleCurl(cmd: string, idx: number, baseTimeMs: number): HarEntry | null {
  const tokens = tokenizeShellCommand(cmd);
  if (tokens.length === 0 || tokens[0] !== 'curl') return null;

  let method = '';
  let url = '';
  const headers: HarNameValue[] = [];
  const dataParts: string[] = [];

  for (let i = 1; i < tokens.length; i += 1) {
    const tok = tokens[i]!;
    if (tok === '-X' || tok === '--request') {
      method = (tokens[++i] ?? 'GET').toUpperCase();
    } else if (tok === '-H' || tok === '--header') {
      const rawHeader = tokens[++i] ?? '';
      const colonIdx = rawHeader.indexOf(':');
      if (colonIdx > 0) {
        headers.push({
          name: rawHeader.slice(0, colonIdx).trim(),
          value: rawHeader.slice(colonIdx + 1).trim(),
        });
      }
    } else if (tok === '-b' || tok === '--cookie') {
      const cookieVal = tokens[++i] ?? '';
      if (cookieVal) headers.push({ name: 'Cookie', value: cookieVal });
    } else if (
      tok === '-d' ||
      tok === '--data' ||
      tok === '--data-raw' ||
      tok === '--data-binary' ||
      tok === '--data-urlencode'
    ) {
      const d = tokens[++i];
      if (d !== undefined) dataParts.push(d);
    } else if (!tok.startsWith('-') && /^https?:\/\//i.test(tok)) {
      url = tok;
    }
  }

  if (!url) return null;
  const bodyText = dataParts.join('&');
  if (!method) {
    method = bodyText ? 'POST' : 'GET';
  }

  const contentTypeHeader = headers.find((h) => h.name.toLowerCase() === 'content-type')?.value;
  const inferredMime =
    contentTypeHeader ||
    (bodyText.trim().startsWith('{') || bodyText.trim().startsWith('[')
      ? 'application/json'
      : bodyText
        ? 'application/x-www-form-urlencoded'
        : 'application/json');

  return {
    startedDateTime: new Date(baseTimeMs + idx * 500).toISOString(),
    time: 40,
    request: {
      method,
      url,
      headers,
      ...(bodyText
        ? {
            postData: {
              mimeType: inferredMime,
              text: bodyText,
            },
          }
        : {}),
    },
    response: {
      status: 200,
      headers: [{ name: 'Content-Type', value: 'application/json' }],
      content: { mimeType: 'application/json', text: '{}' },
    },
  };
}

function parseFetchCalls(raw: string, baseTimeMs: number): HarEntry[] {
  const entries: HarEntry[] = [];
  const fetchRe = /fetch\(\s*(['"`])(https?:\/\/[^'"`]+)\1\s*(?:,\s*(\{[\s\S]*?\}))?\s*\)\s*;?/g;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = fetchRe.exec(raw)) !== null) {
    const url = match[2]!;
    const optionsRaw = match[3];
    let method = 'GET';
    const headers: HarNameValue[] = [];
    let bodyText = '';

    if (optionsRaw) {
      try {
        // Normalize JS object keys/quotes gently or parse JSON-like fetch options
        const jsonified = optionsRaw
          .replace(/([{,]\s*)([a-zA-Z0-9_$]+)\s*:/g, '$1"$2":')
          .replace(/,\s*([}\]])/g, '$1');
        const opts = JSON.parse(jsonified) as {
          method?: string;
          headers?: Record<string, string>;
          body?: unknown;
        };
        if (opts.method) method = String(opts.method).toUpperCase();
        if (opts.headers && typeof opts.headers === 'object') {
          for (const [k, v] of Object.entries(opts.headers)) {
            headers.push({ name: k, value: String(v) });
          }
        }
        if (opts.body !== undefined && opts.body !== null) {
          bodyText = typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body);
        }
      } catch {
        const mMatch = optionsRaw.match(/["']?method["']?\s*:\s*["']([A-Z]+)["']/i);
        if (mMatch?.[1]) method = mMatch[1].toUpperCase();
      }
    }

    const ct =
      headers.find((h) => h.name.toLowerCase() === 'content-type')?.value ||
      (bodyText.trim().startsWith('{') ? 'application/json' : 'application/x-www-form-urlencoded');

    entries.push({
      startedDateTime: new Date(baseTimeMs + idx * 500).toISOString(),
      time: 40,
      request: {
        method,
        url,
        headers,
        ...(bodyText
          ? {
              postData: {
                mimeType: ct,
                text: bodyText,
              },
            }
          : {}),
      },
      response: {
        status: 200,
        headers: [{ name: 'Content-Type', value: 'application/json' }],
        content: { mimeType: 'application/json', text: '{}' },
      },
    });
    idx += 1;
  }

  return entries;
}

export function parseClipboardCaptureToHar(raw: string): HarArchive {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('Clipboard capture is empty.');
  }

  // 1. Direct HAR JSON
  if (trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed) as HarArchive;
    if (parsed?.log?.entries && Array.isArray(parsed.log.entries)) {
      return parsed;
    }
    throw new Error('JSON object is missing log.entries[].');
  }

  const baseTimeMs = Date.now();

  // 2. Chrome DevTools Copy as fetch
  if (/\bfetch\s*\(/.test(trimmed)) {
    const fetchEntries = parseFetchCalls(trimmed, baseTimeMs);
    if (fetchEntries.length > 0) {
      return {
        log: {
          version: '1.2',
          creator: { name: 'har2flow-clipboard-fetch', version: '0.1.0' },
          entries: fetchEntries,
        },
      };
    }
  }

  // 3. Chrome DevTools Copy as cURL (single or multi-command)
  const curlBlocks = trimmed
    .split(/(?=^\s*curl\s+)/m)
    .map((b) => b.trim())
    .filter((b) => b.startsWith('curl'));
  const curlEntries: HarEntry[] = [];
  curlBlocks.forEach((block, idx) => {
    const parsed = parseSingleCurl(block, idx, baseTimeMs);
    if (parsed) curlEntries.push(parsed);
  });

  if (curlEntries.length > 0) {
    return {
      log: {
        version: '1.2',
        creator: { name: 'har2flow-clipboard-curl', version: '0.1.0' },
        entries: curlEntries,
      },
    };
  }

  throw new Error(
    'Unrecognized capture format. Paste a HAR 1.2 JSON, DevTools fetch(...) snippet, or curl command(s).',
  );
}
