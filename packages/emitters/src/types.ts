export interface N8nNode {
  id: string;
  name: string;
  type: string;
  typeVersion: number;
  position: [number, number];
  parameters: Record<string, unknown>;
  onError?: 'continueRegularOutput' | 'continueErrorOutput' | 'stopWorkflow';
}

export interface N8nConnectionTarget {
  node: string;
  type: 'main';
  index: number;
}

export interface N8nWorkflow {
  name: string;
  nodes: N8nNode[];
  connections: Record<string, { main: N8nConnectionTarget[][] }>;
  active: boolean;
  settings: {
    executionOrder: 'v1';
  };
  pinData: Record<string, unknown>;
  meta: {
    templateCredsSetupCompleted: boolean;
    generatedBy: string;
  };
}

export interface McpServerBundle {
  packageName: string;
  files: {
    'package.json': string;
    'tsconfig.json': string;
    '.env.example': string;
    'schemas.ts': string;
    'server.ts': string;
    'server.test.ts': string;
  };
  toolNames: string[];
  claudeMcpConfigJson: string;
}

export interface SecurityAuditCheck {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface SecurityAuditReport {
  passed: boolean;
  checks: SecurityAuditCheck[];
}
