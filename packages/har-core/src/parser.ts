import { z } from 'zod';
import { evaluateEntryRelevance } from './noise-filter.js';
import { RedactionContext } from './redactor.js';
import { generateSessionSalt, saltedFingerprint, sha256Hex, shannonEntropy } from './sha256.js';
import type {
  CompressionStats,
  GraphqlInfo,
  HarArchive,
  HarEntry,
  HarFilterConfig,
  HarPipelineResult,
  HtmlCsrfToken,
  NoiseCategory,
  NormalizedEntry,
  RedactedSecret,
  RequestBodyEncoding,
  StrippedEntrySummary,
  TokenObservation,
} from './types.js';

const HarArchiveSchema = z.object({
  log: z.object({
    version: z.string().optional(),
    creator: z
      .object({
        name: z.string().optional(),
        version: z.string().optional(),
      })
      .optional(),
    entries: z.array(
      z.object({
        startedDateTime: z.string().default(() => new Date(0).toISOString()),
        time: z.number().optional(),
        _resourceType: z.string().optional(),
        request: z.object({
          method: z.string().default('GET'),
          url: z.string(),
          httpVersion: z.string().optional(),
          cookies: z.array(z.object({ name: z.string(), value: z.string() }).passthrough()).optional(),
          headers: z.array(z.object({ name: z.string(), value: z.string() })).optional(),
          queryString: z.array(z.object({ name: z.string(), value: z.string() })).optional(),
          postData: z
            .object({
              mimeType: z.string().optional(),
              text: z.string().optional(),
              params: z
                .array(
                  z.object({
                    name: z.string(),
                    value: z.string().optional(),
                    fileName: z.string().optional(),
                    contentType: z.string().optional(),
                  }),
                )
                .optional(),
            })
            .optional(),
        }),
        response: z.object({
          status: z.number().default(200),
          statusText: z.string().optional(),
          httpVersion: z.string().optional(),
          cookies: z.array(z.object({ name: z.string(), value: z.string() }).passthrough()).optional(),
          headers: z.array(z.object({ name: z.string(), value: z.string() })).optional(),
          content: z
            .object({
              size: z.number().optional(),
              mimeType: z.string().optional(),
              text: z.string().optional(),
              encoding: z.string().optional(),
            })
            .optional(),
          redirectURL: z.string().optional(),
        }),
      }),
    ),
  }),
});

export const DEFAULT_HAR_FILTER_CONFIG: HarFilterConfig = {
  keepOptions: false,
  keepHtmlCsrf: true,
  keepGraphql: true,
  includeDomains: [],
  excludeDomains: [],
  forceIncludeDomains: [],
  minTokenLength: 4,
  minEntropyBits: 1.8,
};

export function extractHtmlCsrfTokens(
  html: string,
  salt: string,
  entryId: string,
): { tokens: HtmlCsrfToken[]; observations: TokenObservation[]; secrets: RedactedSecret[] } {
  const tokens: HtmlCsrfToken[] = [];
  const observations: TokenObservation[] = [];
  const secrets: RedactedSecret[] = [];
  if (!html) return { tokens, observations, secrets };

  const metaRegex = /<meta\b([^>]*)>/gi;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = metaRegex.exec(html)) !== null) {
    const attrs = match[1] ?? '';
    const nameMatch = attrs.match(/\bname=["']([^"']+)["']/i);
    const contentMatch = attrs.match(/\bcontent=["']([^"']+)["']/i);
    const name = nameMatch?.[1];
    const value = contentMatch?.[1];
    if (name && value && /csrf|xsrf|_token/i.test(name)) {
      idx += 1;
      const fp = saltedFingerprint(value, salt);
      const envVarName = 'HAR2FLOW_CSRF_TOKEN';
      const maskedValue = `{{$env.${envVarName}}}`;
      tokens.push({
        source: 'meta',
        name,
        fingerprint: fp,
        maskedValue,
        selector: `meta[name="${name}"]`,
      });
      observations.push({
        location: 'html_meta',
        path: `meta[name="${name}"]`,
        keyName: name,
        fingerprint: fp,
        isSecret: true,
        maskedValue,
        safeLiteral: null,
        entropy: shannonEntropy(value),
        length: value.length,
        envVarName,
        tokenHint: 'csrf',
      });
      secrets.push({
        id: `${entryId}:html_meta_${idx}`,
        kind: 'csrf_token',
        location: 'response_html',
        keyName: name,
        envVarName,
        fingerprint: fp,
        maskedPreview: `${value.slice(0, 2)}*** (${fp})`,
        entryId,
      });
    }
  }

  const inputRegex = /<input\b([^>]*)>/gi;
  while ((match = inputRegex.exec(html)) !== null) {
    const attrs = match[1] ?? '';
    const typeMatch = attrs.match(/\btype=["']([^"']+)["']/i);
    const nameMatch = attrs.match(/\bname=["']([^"']+)["']/i);
    const valueMatch = attrs.match(/\bvalue=["']([^"']+)["']/i);
    const isHidden = !typeMatch || typeMatch[1]?.toLowerCase() === 'hidden';
    const name = nameMatch?.[1];
    const value = valueMatch?.[1];
    if (isHidden && name && value && /csrf|xsrf|_token|verification/i.test(name)) {
      idx += 1;
      const fp = saltedFingerprint(value, salt);
      const envVarName = 'HAR2FLOW_CSRF_TOKEN';
      const maskedValue = `{{$env.${envVarName}}}`;
      tokens.push({
        source: 'input',
        name,
        fingerprint: fp,
        maskedValue,
        selector: `input[name="${name}"]`,
      });
      observations.push({
        location: 'html_input',
        path: `input[name="${name}"]`,
        keyName: name,
        fingerprint: fp,
        isSecret: true,
        maskedValue,
        safeLiteral: null,
        entropy: shannonEntropy(value),
        length: value.length,
        envVarName,
        tokenHint: 'csrf',
      });
      secrets.push({
        id: `${entryId}:html_input_${idx}`,
        kind: 'csrf_token',
        location: 'response_html',
        keyName: name,
        envVarName,
        fingerprint: fp,
        maskedPreview: `${value.slice(0, 2)}*** (${fp})`,
        entryId,
      });
    }
  }

  return { tokens, observations, secrets };
}

function parseCookieHeaderString(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const pair of raw.split(';')) {
    const idx = pair.indexOf('=');
    if (idx <= 0) continue;
    const name = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    if (name) out[name] = val;
  }
  return out;
}

function parseSetCookieHeaderValue(raw: string): { name: string; value: string } | null {
  const firstSegment = raw.split(';')[0] ?? '';
  const idx = firstSegment.indexOf('=');
  if (idx <= 0) return null;
  const name = firstSegment.slice(0, idx).trim();
  const value = firstSegment.slice(idx + 1).trim();
  if (!name) return null;
  return { name, value };
}

function tryParseJson(raw: string | undefined): unknown {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || (!trimmed.startsWith('{') && !trimmed.startsWith('['))) {
    return null;
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

function parseFormBody(entry: HarEntry): Record<string, string> | null {
  const postData = entry.request.postData;
  if (!postData) return null;
  if (postData.params && postData.params.length > 0) {
    const out: Record<string, string> = {};
    for (const p of postData.params) {
      out[p.name] = p.value ?? '';
    }
    return out;
  }
  const mime = (postData.mimeType ?? '').toLowerCase();
  if (mime.includes('application/x-www-form-urlencoded') && postData.text) {
    const params = new URLSearchParams(postData.text);
    const out: Record<string, string> = {};
    params.forEach((v, k) => {
      out[k] = v;
    });
    return out;
  }
  return null;
}

function detectGraphql(url: URL, rawReqBody: unknown): GraphqlInfo | null {
  if (!rawReqBody || typeof rawReqBody !== 'object' || Array.isArray(rawReqBody)) {
    return null;
  }
  const bodyObj = rawReqBody as Record<string, unknown>;
  const query = typeof bodyObj.query === 'string' ? bodyObj.query : null;
  if (!query && !url.pathname.toLowerCase().includes('graphql')) {
    return null;
  }
  if (!query) return null;

  let operationType: GraphqlInfo['operationType'] = 'unknown';
  const opTypeMatch = query.trim().match(/^(query|mutation|subscription)\b/i);
  if (opTypeMatch?.[1]) {
    operationType = opTypeMatch[1].toLowerCase() as GraphqlInfo['operationType'];
  } else if (query.trim().startsWith('{')) {
    operationType = 'query';
  }

  let operationName = typeof bodyObj.operationName === 'string' && bodyObj.operationName.trim()
    ? bodyObj.operationName.trim()
    : '';

  if (!operationName) {
    const namedMatch = query.match(/^(?:query|mutation|subscription)\s+([A-Za-z0-9_]+)/i);
    if (namedMatch?.[1]) {
      operationName = namedMatch[1];
    } else {
      const rootFieldMatch = query.match(/\{\s*([A-Za-z0-9_]+)/);
      operationName = rootFieldMatch?.[1] ?? 'AnonymousOperation';
    }
  }

  const variables =
    bodyObj.variables && typeof bodyObj.variables === 'object' && !Array.isArray(bodyObj.variables)
      ? (bodyObj.variables as Record<string, unknown>)
      : undefined;

  return { operationName, operationType, variables };
}

export function parseAndSanitizeHar(
  input: string | HarArchive,
  partialConfig: Partial<HarFilterConfig> = {},
): HarPipelineResult {
  const config: HarFilterConfig = {
    ...DEFAULT_HAR_FILTER_CONFIG,
    ...partialConfig,
    includeDomains: partialConfig.includeDomains ?? DEFAULT_HAR_FILTER_CONFIG.includeDomains,
    excludeDomains: partialConfig.excludeDomains ?? DEFAULT_HAR_FILTER_CONFIG.excludeDomains,
    forceIncludeDomains: partialConfig.forceIncludeDomains ?? DEFAULT_HAR_FILTER_CONFIG.forceIncludeDomains,
  };

  const salt = config.salt || generateSessionSalt();
  const saltFingerprint = sha256Hex(salt).slice(0, 12);
  const warnings: string[] = [];

  let parsedRaw: unknown;
  if (typeof input === 'string') {
    try {
      parsedRaw = JSON.parse(input);
    } catch (err) {
      throw new Error(`Invalid HAR JSON: ${err instanceof Error ? err.message : String(err)}`);
    }
  } else {
    parsedRaw = input;
  }

  const validation = HarArchiveSchema.safeParse(parsedRaw);
  if (!validation.success) {
    const firstIssue = validation.error.issues[0];
    throw new Error(
      `Invalid HAR 1.2 archive structure at ${firstIssue?.path.join('.') || 'root'}: ${firstIssue?.message || 'schema mismatch'}`,
    );
  }

  const rawEntries = validation.data.log.entries as HarEntry[];
  const breakdown: Record<NoiseCategory, number> = {
    static_asset: 0,
    tracker_domain: 0,
    cors_preflight: 0,
    non_api_mime: 0,
    excluded_domain: 0,
    empty_response: 0,
  };

  const stripped: StrippedEntrySummary[] = [];
  const retainedEntries: NormalizedEntry[] = [];
  const allSecrets: RedactedSecret[] = [];
  const originCounts = new Map<string, number>();

  rawEntries.forEach((rawEntry, originalIndex) => {
    const decision = evaluateEntryRelevance(rawEntry, config);
    if (!decision.keep) {
      const cat = decision.category ?? 'non_api_mime';
      breakdown[cat] += 1;
      stripped.push({
        index: originalIndex,
        method: (rawEntry.request.method || 'GET').toUpperCase(),
        url: rawEntry.request.url,
        status: rawEntry.response.status,
        category: cat,
        reason: decision.reason ?? 'Filtered noise',
      });
      return;
    }

    const entryId = `entry_${retainedEntries.length + 1}`;
    const url = new URL(rawEntry.request.url);
    const origin = url.origin;
    originCounts.set(origin, (originCounts.get(origin) ?? 0) + 1);

    const method = (rawEntry.request.method || 'GET').toUpperCase();
    const pathSegments = url.pathname.split('/').filter(Boolean);
    const timestampMs = Date.parse(rawEntry.startedDateTime) || originalIndex * 100;

    const redactor = new RedactionContext(salt, entryId);
    const producedTokens: TokenObservation[] = [];
    const consumedTokens: TokenObservation[] = [];

    // 1. Path segments (consumed tokens)
    pathSegments.forEach((seg, segIdx) => {
      const prevSeg = segIdx > 0 ? pathSegments[segIdx - 1]! : 'root';
      const res = redactor.redactScalar(prevSeg, seg, 'request_query', 'request_path', `path[${segIdx}]`);
      if (res.observation) consumedTokens.push(res.observation);
    });

    // 2. Query string
    const queryParams: Record<string, string> = {};
    const combinedQuery: Array<{ name: string; value: string }> = [];
    url.searchParams.forEach((v, k) => combinedQuery.push({ name: k, value: v }));
    if (combinedQuery.length === 0 && rawEntry.request.queryString) {
      for (const q of rawEntry.request.queryString) {
        combinedQuery.push({ name: q.name, value: q.value });
      }
    }
    for (const q of combinedQuery) {
      const res = redactor.redactScalar(q.name, q.value, 'request_query', 'request_query', `query.${q.name}`);
      queryParams[q.name] = res.maskedText;
      if (res.observation) consumedTokens.push(res.observation);
    }

    // 3. Request cookies (both HAR cookies array and Cookie header)
    const requestCookies: Record<string, string> = {};
    for (const c of rawEntry.request.cookies ?? []) {
      const res = redactor.redactScalar(c.name, c.value, 'request_cookie', 'request_cookie', `cookies.${c.name}`);
      requestCookies[c.name] = res.maskedText;
      if (res.observation) consumedTokens.push(res.observation);
    }

    // 4. Request headers
    const requestHeaders: Record<string, string> = {};
    for (const h of rawEntry.request.headers ?? []) {
      const hLower = h.name.toLowerCase();
      if (hLower === 'cookie') {
        const parsedCookieMap = parseCookieHeaderString(h.value);
        const maskedPairs: string[] = [];
        for (const [cName, cVal] of Object.entries(parsedCookieMap)) {
          if (requestCookies[cName] === undefined) {
            const res = redactor.redactScalar(cName, cVal, 'request_cookie', 'request_cookie', `cookies.${cName}`);
            requestCookies[cName] = res.maskedText;
            if (res.observation) consumedTokens.push(res.observation);
          }
          maskedPairs.push(`${cName}=${requestCookies[cName]}`);
        }
        requestHeaders[h.name] = maskedPairs.join('; ');
        continue;
      }
      const res = redactor.redactScalar(h.name, h.value, 'request_header', 'request_header', `headers.${h.name}`);
      requestHeaders[h.name] = res.maskedText;
      if (res.observation) consumedTokens.push(res.observation);
    }

    // 5. Request body (JSON or form)
    const reqMime =
      rawEntry.request.postData?.mimeType ||
      requestHeaders['content-type'] ||
      requestHeaders['Content-Type'] ||
      '';
    const rawReqJson = tryParseJson(rawEntry.request.postData?.text);
    const rawReqForm = rawReqJson ? null : parseFormBody(rawEntry);
    const graphql = config.keepGraphql ? detectGraphql(url, rawReqJson) : null;

    let sanitizedReqBody: unknown = null;
    let requestBodyEncoding: RequestBodyEncoding = 'none';
    const reqMimeLower = reqMime.toLowerCase();

    if (rawReqJson !== null) {
      requestBodyEncoding = 'json';
      const tree = redactor.redactJsonTree(rawReqJson, 'request_body', 'request_body', '$', 'body');
      sanitizedReqBody = tree.sanitized;
      consumedTokens.push(...tree.observations);
    } else if (rawReqForm !== null) {
      requestBodyEncoding = reqMimeLower.includes('multipart/form-data')
        ? 'multipart'
        : 'form-urlencoded';
      const tree = redactor.redactJsonTree(rawReqForm, 'request_body', 'request_body', '$', 'form');
      sanitizedReqBody = tree.sanitized;
      consumedTokens.push(...tree.observations);
    } else if (rawEntry.request.postData?.text) {
      requestBodyEncoding = reqMimeLower.includes('multipart/form-data')
        ? 'multipart'
        : reqMimeLower.includes('form-urlencoded')
          ? 'form-urlencoded'
          : 'text';
      sanitizedReqBody = rawEntry.request.postData.text;
    }

    // 6. Response cookies & Set-Cookie headers
    const responseCookies: Record<string, string> = {};
    for (const c of rawEntry.response.cookies ?? []) {
      const res = redactor.redactScalar(
        c.name,
        c.value,
        'response_set_cookie',
        'set_cookie',
        `cookies.${c.name}`,
      );
      responseCookies[c.name] = res.maskedText;
      if (res.observation) producedTokens.push(res.observation);
    }

    const responseHeaders: Record<string, string> = {};
    for (const h of rawEntry.response.headers ?? []) {
      const hLower = h.name.toLowerCase();
      if (hLower === 'set-cookie') {
        const parsedSet = parseSetCookieHeaderValue(h.value);
        if (parsedSet) {
          if (responseCookies[parsedSet.name] === undefined) {
            const res = redactor.redactScalar(
              parsedSet.name,
              parsedSet.value,
              'response_set_cookie',
              'set_cookie',
              `cookies.${parsedSet.name}`,
            );
            responseCookies[parsedSet.name] = res.maskedText;
            if (res.observation) producedTokens.push(res.observation);
          }
          responseHeaders[h.name] = `${parsedSet.name}=${responseCookies[parsedSet.name]}; Path=/; HttpOnly`;
        } else {
          responseHeaders[h.name] = '[REDACTED_SET_COOKIE]';
        }
        continue;
      }
      const res = redactor.redactScalar(
        h.name,
        h.value,
        'response_header',
        'response_header',
        `headers.${h.name}`,
      );
      responseHeaders[h.name] = res.maskedText;
      if (res.observation) producedTokens.push(res.observation);
    }

    // 7. Response body (JSON or HTML CSRF)
    const resMime =
      rawEntry.response.content?.mimeType ||
      responseHeaders['content-type'] ||
      responseHeaders['Content-Type'] ||
      '';
    let resText = rawEntry.response.content?.text ?? '';
    if (rawEntry.response.content?.encoding === 'base64' && resText) {
      try {
        if (typeof atob === 'function') {
          resText = atob(resText);
        } else {
          resText = Buffer.from(resText, 'base64').toString('utf8');
        }
      } catch {
        warnings.push(`Failed to decode base64 response body on ${method} ${url.pathname}`);
      }
    }

    let sanitizedResBody: unknown = null;
    let htmlCsrfTokens: HtmlCsrfToken[] = [];
    const rawResJson = tryParseJson(resText);

    if (rawResJson !== null) {
      const tree = redactor.redactJsonTree(rawResJson, 'response_body', 'response_json', '$', 'response');
      sanitizedResBody = tree.sanitized;
      producedTokens.push(...tree.observations);
    } else if (resMime.toLowerCase().includes('text/html') && resText) {
      const htmlExtracted = extractHtmlCsrfTokens(resText, salt, entryId);
      htmlCsrfTokens = htmlExtracted.tokens;
      producedTokens.push(...htmlExtracted.observations);
      allSecrets.push(...htmlExtracted.secrets);
      sanitizedResBody = {
        _htmlSummary: true,
        csrfTokens: htmlCsrfTokens.map((t) => ({ name: t.name, selector: t.selector, value: t.maskedValue })),
      };
    }

    allSecrets.push(...redactor.secrets);

    retainedEntries.push({
      id: entryId,
      originalIndex,
      startedDateTime: rawEntry.startedDateTime,
      timestampMs,
      durationMs: Math.round(rawEntry.time ?? 0),
      relevanceWeight: decision.weight,
      method,
      url: `${url.origin}${url.pathname}`,
      origin,
      pathname: url.pathname,
      pathSegments,
      queryParams,
      requestHeaders,
      requestCookies,
      requestMimeType: reqMime,
      requestBodyEncoding,
      requestBody: sanitizedReqBody,
      requestRawText: rawReqForm ? JSON.stringify(sanitizedReqBody) : null,
      status: rawEntry.response.status,
      statusText: rawEntry.response.statusText ?? '',
      responseHeaders,
      responseCookies,
      responseMimeType: resMime,
      responseBody: sanitizedResBody,
      htmlCsrfTokens,
      graphql,
      producedTokens,
      consumedTokens,
    });
  });

  // Sort retained entries chronologically while preserving original order on tie
  retainedEntries.sort((a, b) =>
    a.timestampMs !== b.timestampMs ? a.timestampMs - b.timestampMs : a.originalIndex - b.originalIndex,
  );

  // Pick primary origin by highest count
  let primaryOrigin = '';
  let maxOriginCount = -1;
  for (const [orig, count] of originCounts.entries()) {
    if (count > maxOriginCount) {
      maxOriginCount = count;
      primaryOrigin = orig;
    }
  }

  const uniqueFingerprints = new Set(allSecrets.map((s) => s.fingerprint));
  const rawCount = rawEntries.length;
  const retainedCount = retainedEntries.length;
  const strippedCount = stripped.length;
  const compressionRatio = rawCount > 0 ? Number(((strippedCount / rawCount) * 100).toFixed(1)) : 0;

  const stats: CompressionStats = {
    rawCount,
    retainedCount,
    strippedCount,
    compressionRatio,
    breakdown,
    secretsRedactedCount: allSecrets.length,
    uniqueSecretsCount: uniqueFingerprints.size,
  };

  return {
    config,
    saltFingerprint,
    primaryOrigin,
    entries: retainedEntries,
    stripped,
    secrets: allSecrets,
    stats,
    warnings,
  };
}
