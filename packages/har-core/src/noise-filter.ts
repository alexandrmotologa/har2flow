import type { HarEntry, HarFilterConfig, NoiseCategory } from './types.js';

export const TRACKER_DOMAIN_SUFFIXES = [
  'google-analytics.com',
  'googletagmanager.com',
  'analytics.google.com',
  'doubleclick.net',
  'googlesyndication.com',
  'googleadservices.com',
  'sentry.io',
  'ingest.sentry.io',
  'segment.io',
  'segment.com',
  'cdn.segment.com',
  'mixpanel.com',
  'api-js.mixpanel.com',
  'amplitude.com',
  'api2.amplitude.com',
  'hotjar.com',
  'static.hotjar.com',
  'datadoghq.com',
  'browser-intake-datadoghq.com',
  'clarity.ms',
  'intercom.io',
  'api-iam.intercom.io',
  'widget.intercom.io',
  'connect.facebook.net',
  'facebook.com',
  'fullstory.com',
  'rs.fullstory.com',
  'logrocket.io',
  'logrocket.com',
  'posthog.com',
  'app.posthog.com',
  'us.i.posthog.com',
  'heapanalytics.com',
  'heap.io',
  'newrelic.com',
  'bam.nr-data.net',
  'bugsnag.com',
  'rollbar.com',
  'launchdarkly.com',
  'events.launchdarkly.com',
  'optimizely.com',
  'hubspot.com',
  'hs-analytics.net',
  'hsforms.com',
  'linkedin.com',
  'px.ads.linkedin.com',
  'ads.twitter.com',
  'analytics.tiktok.com',
  'pendo.io',
  'cdn.pendo.io',
  'appcues.com',
  'cookiebot.com',
  'onetrust.com',
  'cdn.cookielaw.org',
  'cloudflareinsights.com',
  'fonts.googleapis.com',
  'fonts.gstatic.com',
];

const STATIC_EXTENSIONS = new Set([
  'js', 'mjs', 'cjs', 'css', 'scss', 'less', 'map',
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'ico', 'bmp', 'tiff',
  'woff', 'woff2', 'ttf', 'otf', 'eot',
  'mp4', 'webm', 'ogg', 'mp3', 'wav', 'flac',
  'wasm', 'pdf', 'zip',
]);

const STATIC_MIME_PREFIXES = [
  'text/css',
  'text/javascript',
  'application/javascript',
  'application/x-javascript',
  'image/',
  'font/',
  'audio/',
  'video/',
  'application/font-',
  'application/vnd.ms-fontobject',
];

const NON_API_RESOURCE_TYPES = new Set([
  'stylesheet',
  'script',
  'image',
  'font',
  'media',
  'manifest',
  'texttrack',
]);

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export interface FilterDecision {
  keep: boolean;
  weight: number;
  category?: NoiseCategory;
  reason?: string;
}

export function getHostnameSafe(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return '';
  }
}

export function matchesDomainList(hostname: string, domains: string[]): boolean {
  if (!hostname) return false;
  return domains.some((domain) => {
    const clean = domain.trim().toLowerCase();
    if (!clean) return false;
    return hostname === clean || hostname.endsWith(`.${clean}`);
  });
}

function getHeaderCaseInsensitive(
  headers: Array<{ name: string; value: string }> | undefined,
  name: string,
): string {
  if (!headers) return '';
  const target = name.toLowerCase();
  const found = headers.find((h) => h.name.toLowerCase() === target);
  return found?.value ?? '';
}

export function hasHtmlCsrfMarkers(html: string): boolean {
  if (!html) return false;
  return (
    /<meta\b[^>]*name=["'](?:csrf-token|xsrf-token|_csrf|csrf_token|x-csrf-token)["'][^>]*>/i.test(html) ||
    /<input\b[^>]*type=["']hidden["'][^>]*name=["'](?:_token|csrf_token|__RequestVerificationToken|authenticity_token|_csrf)["'][^>]*>/i.test(html)
  );
}

export function evaluateEntryRelevance(
  entry: HarEntry,
  config: HarFilterConfig,
): FilterDecision {
  const method = (entry.request.method || 'GET').toUpperCase();
  const urlStr = entry.request.url || '';
  let parsedUrl: URL | null = null;
  try {
    parsedUrl = new URL(urlStr);
  } catch {
    return {
      keep: false,
      weight: 0,
      category: 'non_api_mime',
      reason: 'Malformed request URL',
    };
  }

  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    return {
      keep: false,
      weight: 0,
      category: 'non_api_mime',
      reason: `Unsupported scheme ${parsedUrl.protocol}`,
    };
  }

  const hostname = parsedUrl.hostname.toLowerCase();
  const isForceIncluded =
    Boolean(config.forceIncludeDomains?.length) &&
    matchesDomainList(hostname, config.forceIncludeDomains ?? []);

  if (!isForceIncluded && config.includeDomains.length > 0 && !matchesDomainList(hostname, config.includeDomains)) {
    return {
      keep: false,
      weight: 0,
      category: 'excluded_domain',
      reason: `Host ${hostname} not in includeDomains`,
    };
  }

  if (!isForceIncluded && matchesDomainList(hostname, config.excludeDomains)) {
    return {
      keep: false,
      weight: 0,
      category: 'excluded_domain',
      reason: `Host ${hostname} matched custom excludeDomains`,
    };
  }

  if (!isForceIncluded && matchesDomainList(hostname, TRACKER_DOMAIN_SUFFIXES)) {
    return {
      keep: false,
      weight: 0,
      category: 'tracker_domain',
      reason: `Telemetry/tracker host ${hostname}`,
    };
  }

  // Common analytics paths on first-party domains
  const pathnameLower = parsedUrl.pathname.toLowerCase();
  if (
    pathnameLower.endsWith('/collect') ||
    pathnameLower.includes('/gtag/') ||
    pathnameLower.includes('/beacon') ||
    pathnameLower.includes('/pixel') ||
    pathnameLower.includes('/cdn-cgi/rum')
  ) {
    return {
      keep: false,
      weight: 0,
      category: 'tracker_domain',
      reason: `Telemetry endpoint path ${parsedUrl.pathname}`,
    };
  }

  if (method === 'OPTIONS' && !config.keepOptions) {
    return {
      keep: false,
      weight: 0,
      category: 'cors_preflight',
      reason: 'CORS preflight OPTIONS request',
    };
  }

  const extMatch = pathnameLower.match(/\.([a-z0-9]+)$/);
  const ext = extMatch?.[1] ?? '';
  if (ext && STATIC_EXTENSIONS.has(ext)) {
    return {
      keep: false,
      weight: 0,
      category: 'static_asset',
      reason: `Static file extension .${ext}`,
    };
  }

  const resourceType = (entry._resourceType ?? '').toLowerCase();
  if (resourceType && NON_API_RESOURCE_TYPES.has(resourceType)) {
    return {
      keep: false,
      weight: 0,
      category: 'static_asset',
      reason: `Browser resourceType=${resourceType}`,
    };
  }

  const reqMime = (
    entry.request.postData?.mimeType ||
    getHeaderCaseInsensitive(entry.request.headers, 'content-type')
  ).toLowerCase();
  const resMime = (
    entry.response.content?.mimeType ||
    getHeaderCaseInsensitive(entry.response.headers, 'content-type')
  ).toLowerCase();

  if (STATIC_MIME_PREFIXES.some((prefix) => resMime.startsWith(prefix))) {
    return {
      keep: false,
      weight: 0,
      category: 'static_asset',
      reason: `Static MIME type ${resMime.split(';')[0]}`,
    };
  }

  const resText = entry.response.content?.text ?? '';
  const hasJson =
    resMime.includes('json') ||
    reqMime.includes('json') ||
    resMime.includes('problem+json') ||
    resMime.includes('vnd.api+json');
  const hasForm =
    reqMime.includes('application/x-www-form-urlencoded') ||
    reqMime.includes('multipart/form-data');
  const hasHtmlCsrf =
    config.keepHtmlCsrf &&
    resMime.includes('text/html') &&
    hasHtmlCsrfMarkers(resText);
  const hasSetCookie = (entry.response.headers ?? []).some(
    (h) => h.name.toLowerCase() === 'set-cookie',
  ) || (entry.response.cookies?.length ?? 0) > 0;
  const isApiPath =
    pathnameLower.includes('/api/') ||
    pathnameLower.includes('/graphql') ||
    pathnameLower.includes('/oauth') ||
    pathnameLower.includes('/auth/') ||
    pathnameLower.includes('/v1/') ||
    pathnameLower.includes('/v2/') ||
    pathnameLower.includes('/v3/') ||
    pathnameLower.includes('/rest/');
  const isRedirectWithLocation =
    entry.response.status >= 300 &&
    entry.response.status < 400 &&
    Boolean(getHeaderCaseInsensitive(entry.response.headers, 'location'));

  const isApiSignal =
    hasJson ||
    hasForm ||
    hasHtmlCsrf ||
    hasSetCookie ||
    isRedirectWithLocation ||
    (isApiPath && !resMime.startsWith('text/html'));

  if (!isApiSignal) {
    return {
      keep: false,
      weight: 0,
      category: 'non_api_mime',
      reason: `Non-API MIME (${resMime.split(';')[0] || 'unknown'})`,
    };
  }

  // Formula: W(e_i) = 1_api * (1 - 1_tracker) * (1 + alpha * 1_mutating + beta * 1_auth)
  const alpha = 0.5;
  const beta = 0.5;
  const isMutating = MUTATING_METHODS.has(method) ? 1 : 0;
  const hasAuthHeader = (entry.request.headers ?? []).some((h) => {
    const n = h.name.toLowerCase();
    return n === 'authorization' || n === 'x-csrf-token' || n === 'x-xsrf-token' || n === 'x-api-key';
  }) || hasSetCookie ? 1 : 0;

  const weight = Number((1 + alpha * isMutating + beta * hasAuthHeader).toFixed(2));
  return {
    keep: true,
    weight,
  };
}
