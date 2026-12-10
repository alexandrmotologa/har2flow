import { saltedFingerprint, shannonEntropy } from './sha256.js';
import type { RedactedSecret, SecretKind, TokenObservation } from './types.js';

const JWT_REGEX = /^eyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]*$/;
const EMAIL_REGEX = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i;
const CARD_CANDIDATE_REGEX = /^(?:\d[ -]*?){13,19}$/;

const SECRET_HEADER_KEYS = new Set([
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'api-key',
  'x-auth-token',
  'x-access-token',
  'x-csrf-token',
  'x-xsrf-token',
  'csrf-token',
  'ocp-apim-subscription-key',
]);

const SECRET_KEY_PATTERNS = [
  /pass(word|wd)?/i,
  /secret/i,
  /access_?token/i,
  /refresh_?token/i,
  /id_?token/i,
  /auth_?token/i,
  /session(_?id|_?token)?/i,
  /csrf/i,
  /xsrf/i,
  /api_?key/i,
  /private_?key/i,
  /bearer/i,
  /^pin$/i,
  /^cvv$/i,
];

const SESSION_COOKIE_PATTERNS = [
  /sess/i,
  /sid$/i,
  /auth/i,
  /token/i,
  /jwt/i,
  /csrf/i,
  /xsrf/i,
  /jsessionid/i,
  /phpsessid/i,
  /connect\.sid/i,
];

const NON_SECRET_TOKEN_SKIP_KEYS = new Set([
  'content-type',
  'accept',
  'accept-encoding',
  'accept-language',
  'user-agent',
  'origin',
  'referer',
  'host',
  'connection',
  'cache-control',
  'pragma',
]);

function luhnCheck(digits: string): boolean {
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let digit = Number.parseInt(digits[i]!, 10);
    if (Number.isNaN(digit)) return false;
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

export function normalizeEnvVarName(rawName: string, fallbackPrefix = 'HAR2FLOW_SECRET'): string {
  const cleaned = rawName
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toUpperCase();
  if (!cleaned) return fallbackPrefix;
  return cleaned.startsWith('HAR2FLOW_') ? cleaned : `HAR2FLOW_${cleaned}`;
}

export interface SecretDetection {
  isSecret: boolean;
  kind?: SecretKind;
  envVarName?: string;
  tokenHint?: TokenObservation['tokenHint'];
  coreValue: string;
  prefix?: string;
}

export function classifyKeyAndValue(
  keyName: string,
  rawValue: string,
  location: RedactedSecret['location'],
): SecretDetection {
  const trimmed = rawValue.trim();
  const keyLower = keyName.toLowerCase();

  // Handle Authorization: Bearer <token> or Basic <token>
  if (keyLower === 'authorization' || keyLower === 'proxy-authorization') {
    const bearerMatch = trimmed.match(/^(Bearer|Token|Api-Key|Basic)\s+(.+)$/i);
    if (bearerMatch) {
      const scheme = bearerMatch[1]!;
      const token = bearerMatch[2]!.trim();
      const isJwt = JWT_REGEX.test(token);
      const kind: SecretKind =
        scheme.toLowerCase() === 'basic' ? 'basic_auth' : isJwt ? 'jwt' : 'bearer_token';
      return {
        isSecret: true,
        kind,
        envVarName: scheme.toLowerCase() === 'basic' ? 'HAR2FLOW_BASIC_AUTH' : 'HAR2FLOW_BEARER_TOKEN',
        tokenHint: isJwt ? 'jwt' : 'oauth_token',
        coreValue: token,
        prefix: `${scheme} `,
      };
    }
    return {
      isSecret: true,
      kind: 'bearer_token',
      envVarName: 'HAR2FLOW_AUTH_HEADER',
      tokenHint: 'oauth_token',
      coreValue: trimmed,
    };
  }

  if (JWT_REGEX.test(trimmed)) {
    return {
      isSecret: true,
      kind: 'jwt',
      envVarName: normalizeEnvVarName(keyName, 'HAR2FLOW_JWT_TOKEN'),
      tokenHint: 'jwt',
      coreValue: trimmed,
    };
  }

  if (location === 'request_cookie' || location === 'response_set_cookie') {
    const isCsrf = /csrf|xsrf/i.test(keyLower);
    const isSession = isCsrf || SESSION_COOKIE_PATTERNS.some((re) => re.test(keyLower)) || trimmed.length >= 12;
    if (isSession) {
      return {
        isSecret: true,
        kind: isCsrf ? 'csrf_token' : 'session_cookie',
        envVarName: normalizeEnvVarName(`COOKIE_${keyName}`),
        tokenHint: isCsrf ? 'csrf' : 'session_cookie',
        coreValue: trimmed,
      };
    }
  }

  if (keyLower.includes('csrf') || keyLower.includes('xsrf')) {
    return {
      isSecret: true,
      kind: 'csrf_token',
      envVarName: normalizeEnvVarName(keyName, 'HAR2FLOW_CSRF_TOKEN'),
      tokenHint: 'csrf',
      coreValue: trimmed,
    };
  }

  if (SECRET_HEADER_KEYS.has(keyLower) && keyLower !== 'cookie' && keyLower !== 'set-cookie') {
    return {
      isSecret: true,
      kind: 'api_key',
      envVarName: normalizeEnvVarName(keyName, 'HAR2FLOW_API_KEY'),
      tokenHint: 'api_key',
      coreValue: trimmed,
    };
  }

  if (SECRET_KEY_PATTERNS.some((re) => re.test(keyLower)) && trimmed.length >= 4) {
    const kind: SecretKind = /pass|pin|cvv/i.test(keyLower)
      ? 'password'
      : /refresh|access|id_token/i.test(keyLower)
        ? 'bearer_token'
        : 'api_key';
    return {
      isSecret: true,
      kind,
      envVarName: normalizeEnvVarName(keyName),
      tokenHint: kind === 'password' ? undefined : 'oauth_token',
      coreValue: trimmed,
    };
  }

  if (EMAIL_REGEX.test(trimmed)) {
    return {
      isSecret: true,
      kind: 'email',
      envVarName: normalizeEnvVarName(keyName, 'HAR2FLOW_USER_EMAIL'),
      coreValue: trimmed,
    };
  }

  if (CARD_CANDIDATE_REGEX.test(trimmed)) {
    const digits = trimmed.replace(/\D/g, '');
    if (digits.length >= 13 && digits.length <= 19 && luhnCheck(digits)) {
      return {
        isSecret: true,
        kind: 'credit_card',
        envVarName: 'HAR2FLOW_CARD_NUMBER',
        coreValue: trimmed,
      };
    }
  }

  return {
    isSecret: false,
    coreValue: trimmed,
    tokenHint: inferNonSecretHint(keyLower, trimmed),
  };
}

function inferNonSecretHint(keyLower: string, value: string): TokenObservation['tokenHint'] {
  if (keyLower.includes('cursor') || keyLower.includes('next_page') || keyLower.includes('page_token')) {
    return 'cursor';
  }
  if (
    keyLower === 'id' ||
    keyLower.endsWith('_id') ||
    keyLower.endsWith('id') ||
    /^[a-z]{2,5}_[a-zA-Z0-9]{3,}$/.test(value) ||
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
  ) {
    return 'entity_id';
  }
  return undefined;
}

export class RedactionContext {
  private readonly salt: string;
  private readonly entryId: string;
  public readonly secrets: RedactedSecret[] = [];
  private secretCounter = 0;

  constructor(salt: string, entryId: string) {
    this.salt = salt;
    this.entryId = entryId;
  }

  redactScalar(
    keyName: string,
    rawValue: string,
    location: RedactedSecret['location'],
    observationLocation: TokenObservation['location'],
    path: string,
  ): { maskedText: string; observation: TokenObservation | null } {
    const detection = classifyKeyAndValue(keyName, rawValue, location);
    const core = detection.coreValue;
    const fp = saltedFingerprint(core, this.salt);
    const entropy = shannonEntropy(core);

    if (detection.isSecret && detection.kind && detection.envVarName) {
      this.secretCounter += 1;
      const maskedToken = `{{$env.${detection.envVarName}}}`;
      const maskedText = detection.prefix ? `${detection.prefix}${maskedToken}` : maskedToken;
      const preview = core.length > 6
        ? `${core.slice(0, 2)}***${core.slice(-2)} (${fp})`
        : `*** (${fp})`;

      this.secrets.push({
        id: `${this.entryId}:sec_${this.secretCounter}`,
        kind: detection.kind,
        location,
        keyName,
        envVarName: detection.envVarName,
        fingerprint: fp,
        maskedPreview: preview,
        entryId: this.entryId,
      });

      return {
        maskedText,
        observation: {
          location: observationLocation,
          path,
          keyName,
          fingerprint: fp,
          isSecret: true,
          maskedValue: maskedText,
          safeLiteral: null,
          entropy,
          length: core.length,
          envVarName: detection.envVarName,
          tokenHint: detection.tokenHint,
        },
      };
    }

    const skipHeader = NON_SECRET_TOKEN_SKIP_KEYS.has(keyName.toLowerCase());
    if (skipHeader) {
      return { maskedText: rawValue, observation: null };
    }

    return {
      maskedText: rawValue,
      observation: {
        location: observationLocation,
        path,
        keyName,
        fingerprint: fp,
        isSecret: false,
        maskedValue: rawValue,
        safeLiteral: rawValue,
        entropy,
        length: core.length,
        tokenHint: detection.tokenHint,
      },
    };
  }

  redactJsonTree(
    node: unknown,
    location: RedactedSecret['location'],
    observationLocation: TokenObservation['location'],
    jsonPath = '$',
    parentKey = 'root',
  ): { sanitized: unknown; observations: TokenObservation[] } {
    const observations: TokenObservation[] = [];

    const walk = (val: unknown, currentPath: string, keyName: string): unknown => {
      if (val === null || val === undefined) {
        return val;
      }
      if (typeof val === 'string') {
        const res = this.redactScalar(keyName, val, location, observationLocation, currentPath);
        if (res.observation) observations.push(res.observation);
        return res.maskedText;
      }
      if (typeof val === 'number') {
        const strVal = String(val);
        const fp = saltedFingerprint(strVal, this.salt);
        const hint = inferNonSecretHint(keyName.toLowerCase(), strVal);
        observations.push({
          location: observationLocation,
          path: currentPath,
          keyName,
          fingerprint: fp,
          isSecret: false,
          maskedValue: strVal,
          safeLiteral: strVal,
          entropy: shannonEntropy(strVal),
          length: strVal.length,
          tokenHint: hint,
        });
        return val;
      }
      if (typeof val === 'boolean') {
        return val;
      }
      if (Array.isArray(val)) {
        return val.map((item, idx) => walk(item, `${currentPath}[${idx}]`, keyName));
      }
      if (typeof val === 'object') {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
          const nextPath = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(k)
            ? `${currentPath}.${k}`
            : `${currentPath}["${k}"]`;
          out[k] = walk(v, nextPath, k);
        }
        return out;
      }
      return val;
    };

    const sanitized = walk(node, jsonPath, parentKey);
    return { sanitized, observations };
  }
}
