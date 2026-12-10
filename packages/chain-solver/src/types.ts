import type { HttpMethod, NormalizedEntry, TokenObservation } from '@har2flow/har-core';

export type EndpointRole =
  | 'auth_root'
  | 'csrf_handshake'
  | 'read_query'
  | 'state_mutation';

export type DependencyTokenKind =
  | 'jwt'
  | 'session_cookie'
  | 'csrf'
  | 'oauth_token'
  | 'cursor'
  | 'entity_id'
  | 'api_key'
  | 'other';

export interface PathParamDefinition {
  name: string;
  segmentIndex: number;
  observedValues: string[];
  sampleFormat: 'uuid' | 'numeric' | 'prefixed_id' | 'hex' | 'string';
}

export interface EndpointCluster {
  id: string;
  operationId: string;
  stepName: string;
  role: EndpointRole;
  method: HttpMethod;
  origin: string;
  parameterizedPath: string;
  pathParams: PathParamDefinition[];
  queryParamKeys: string[];
  entryIds: string[];
  entries: NormalizedEntry[];
  graphqlOperationName?: string;
  graphqlOperationType?: 'query' | 'mutation' | 'subscription' | 'unknown';
  isPaginationEndpoint: boolean;
}

export interface DependencyEdge {
  id: string;
  sourceEntryId: string;
  targetEntryId: string;
  sourceClusterId: string;
  targetClusterId: string;
  sourceStepName: string;
  targetStepName: string;
  sourceLocation: TokenObservation['location'];
  sourcePath: string;
  sourceKey: string;
  targetLocation: TokenObservation['location'];
  targetPath: string;
  targetKey: string;
  tokenKind: DependencyTokenKind;
  fingerprint: string;
  isSecret: boolean;
  confidence: number;
  extractedVarName: string;
  n8nExpression: string;
  targetBindingLabel: string;
}

export interface ExpressionEvaluationResult {
  edgeId: string;
  n8nExpression: string;
  sourceValuePreview: string;
  targetBindingLabel: string;
  verified: boolean;
  note: string;
}

export interface DependencyGraph {
  clusters: EndpointCluster[];
  edges: DependencyEdge[];
  entryToClusterId: Record<string, string>;
  entryStepNames: Record<string, string>;
  authRootIds: string[];
  csrfHandshakeIds: string[];
  paginationEdgeIds: string[];
  evaluations: ExpressionEvaluationResult[];
}
