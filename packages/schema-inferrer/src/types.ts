import type { EndpointRole } from '@har2flow/chain-solver';
import type { HttpMethod } from '@har2flow/har-core';

export type StringFormat = 'uuid' | 'datetime' | 'date' | 'email' | 'uri' | 'jwt';

export type InferredTypeNode =
  | { kind: 'null'; nullable?: boolean }
  | { kind: 'boolean'; nullable?: boolean }
  | { kind: 'integer'; min: number; max: number; nullable?: boolean }
  | { kind: 'number'; min: number; max: number; nullable?: boolean }
  | {
      kind: 'string';
      format?: StringFormat;
      observedValues: string[];
      enumCandidate: boolean;
      nullable?: boolean;
    }
  | { kind: 'array'; items: InferredTypeNode; nullable?: boolean }
  | {
      kind: 'object';
      properties: Record<string, { schema: InferredTypeNode; optional: boolean }>;
      nullable?: boolean;
    }
  | { kind: 'union'; variants: InferredTypeNode[]; nullable?: boolean }
  | { kind: 'unknown'; nullable?: boolean };

export interface SecuritySchemeSummary {
  id: string;
  type: 'http' | 'apiKey';
  scheme?: 'bearer' | 'basic';
  in?: 'header' | 'cookie';
  name?: string;
  description: string;
}

export interface EndpointSchemaBundle {
  clusterId: string;
  operationId: string;
  method: HttpMethod;
  path: string;
  role: EndpointRole;
  pathParamSchema: InferredTypeNode | null;
  querySchema: InferredTypeNode | null;
  requestBodySchema: InferredTypeNode | null;
  responseBodySchema: InferredTypeNode | null;
  responseStatus: number;
  zodBlock: string;
}

export interface InferredApiSpec {
  title: string;
  version: string;
  baseUrl: string;
  securitySchemes: SecuritySchemeSummary[];
  endpoints: EndpointSchemaBundle[];
  zodFileContent: string;
  openApiObject: Record<string, unknown>;
  openApiYaml: string;
}
