export type HttpMethod =
  | 'GET'
  | 'POST'
  | 'PUT'
  | 'PATCH'
  | 'DELETE'
  | 'HEAD'
  | 'OPTIONS'
  | string;

export interface HarNameValue {
  name: string;
  value: string;
}

export interface HarCookie {
  name: string;
  value: string;
  path?: string;
  domain?: string;
  expires?: string;
  httpOnly?: boolean;
  secure?: boolean;
}

export interface HarPostData {
  mimeType?: string;
  text?: string;
  params?: Array<{
    name: string;
    value?: string;
    fileName?: string;
    contentType?: string;
  }>;
}

export interface HarRequest {
  method: string;
  url: string;
  httpVersion?: string;
  cookies?: HarCookie[];
  headers?: HarNameValue[];
  queryString?: HarNameValue[];
  postData?: HarPostData;
  headersSize?: number;
  bodySize?: number;
}

export interface HarContent {
  size?: number;
  mimeType?: string;
  text?: string;
  encoding?: string;
}

export interface HarResponse {
  status: number;
  statusText?: string;
  httpVersion?: string;
  cookies?: HarCookie[];
  headers?: HarNameValue[];
  content?: HarContent;
  redirectURL?: string;
  headersSize?: number;
  bodySize?: number;
}

export interface HarEntry {
  startedDateTime: string;
  time?: number;
  request: HarRequest;
  response: HarResponse;
  _resourceType?: string;
}

export interface HarArchive {
  log: {
    version?: string;
    creator?: { name?: string; version?: string };
    entries: HarEntry[];
  };
}

export interface HarFilterConfig {
  name?: string;
  keepOptions: boolean;
  keepHtmlCsrf: boolean;
  keepGraphql: boolean;
  includeDomains: string[];
  excludeDomains: string[];
  forceIncludeDomains?: string[];
  salt?: string;
  minTokenLength: number;
  minEntropyBits: number;
}

export type RequestBodyEncoding =
  | 'json'
  | 'form-urlencoded'
  | 'multipart'
  | 'text'
  | 'none';

export type NoiseCategory =
  | 'static_asset'
  | 'tracker_domain'
  | 'cors_preflight'
  | 'non_api_mime'
  | 'excluded_domain'
  | 'empty_response';

export interface StrippedEntrySummary {
  index: number;
  method: string;
  url: string;
  status: number;
  category: NoiseCategory;
  reason: string;
}

export type SecretKind =
  | 'jwt'
  | 'bearer_token'
  | 'basic_auth'
  | 'api_key'
  | 'session_cookie'
  | 'csrf_token'
  | 'password'
  | 'email'
  | 'credit_card';

export interface RedactedSecret {
  id: string;
  kind: SecretKind;
  location: 'request_header' | 'request_cookie' | 'request_query' | 'request_body' | 'response_set_cookie' | 'response_header' | 'response_body' | 'response_html';
  keyName: string;
  envVarName: string;
  fingerprint: string;
  maskedPreview: string;
  entryId: string;
}

export interface TokenObservation {
  location:
    | 'set_cookie'
    | 'response_header'
    | 'response_json'
    | 'html_meta'
    | 'html_input'
    | 'request_path'
    | 'request_query'
    | 'request_header'
    | 'request_cookie'
    | 'request_body';
  path: string;
  keyName: string;
  fingerprint: string;
  isSecret: boolean;
  maskedValue: string;
  /** Non-secret literal value (null when redacted) */
  safeLiteral: string | null;
  entropy: number;
  length: number;
  envVarName?: string;
  tokenHint?: 'jwt' | 'session_cookie' | 'csrf' | 'oauth_token' | 'cursor' | 'api_key' | 'entity_id';
}

export interface GraphqlInfo {
  operationName: string;
  operationType: 'query' | 'mutation' | 'subscription' | 'unknown';
  variables?: Record<string, unknown>;
}

export interface HtmlCsrfToken {
  source: 'meta' | 'input';
  name: string;
  fingerprint: string;
  maskedValue: string;
  selector: string;
}

export interface NormalizedEntry {
  id: string;
  originalIndex: number;
  startedDateTime: string;
  timestampMs: number;
  durationMs: number;
  relevanceWeight: number;
  method: HttpMethod;
  url: string;
  origin: string;
  pathname: string;
  pathSegments: string[];
  queryParams: Record<string, string>;
  requestHeaders: Record<string, string>;
  requestCookies: Record<string, string>;
  requestMimeType: string;
  requestBodyEncoding: RequestBodyEncoding;
  requestBody: unknown;
  requestRawText: string | null;
  status: number;
  statusText: string;
  responseHeaders: Record<string, string>;
  responseCookies: Record<string, string>;
  responseMimeType: string;
  responseBody: unknown;
  htmlCsrfTokens: HtmlCsrfToken[];
  graphql: GraphqlInfo | null;
  producedTokens: TokenObservation[];
  consumedTokens: TokenObservation[];
}

export interface CompressionStats {
  rawCount: number;
  retainedCount: number;
  strippedCount: number;
  compressionRatio: number;
  breakdown: Record<NoiseCategory, number>;
  secretsRedactedCount: number;
  uniqueSecretsCount: number;
}

export interface HarPipelineResult {
  config: HarFilterConfig;
  saltFingerprint: string;
  primaryOrigin: string;
  entries: NormalizedEntry[];
  stripped: StrippedEntrySummary[];
  secrets: RedactedSecret[];
  stats: CompressionStats;
  warnings: string[];
}
