# Architecture overview

`har2flow` is organized as a pipeline of four pure TypeScript packages shared by two delivery targets (`apps/cli` and `apps/web`).

## Pipeline stages

```text
HAR 1.2 JSON
  |
  v
[1] packages/har-core
    - Validates entries and recovers malformed payloads safely
    - Scores entries with W(e_i) to prune assets, fonts, and telemetry
    - Parses GraphQL operations and HTML meta/hidden CSRF tokens
    - Masks secrets via per-session salted SHA-256 fingerprints
  |
  v
[2] packages/chain-solver
    - Indexes response producers (Set-Cookie, headers, JSONPath, HTML meta/input)
    - Matches downstream consumers (path, query, headers, cookies, body)
    - Groups sibling URLs into parameterized routes (/invoices/{invoiceId})
    - Evaluates generated n8n expressions against captured samples
  |
  v
[3] packages/schema-inferrer
    - Merges observed request and response payloads using a type lattice
    - Infers UUIDs, ISO datetimes, emails, enums, optional fields, and nullability
    - Emits Zod TypeScript schemas and OpenAPI 3.1.0 YAML/JSON
  |
  v
[4] packages/emitters
    - Emits n8n Workflow JSON with chained HTTP Request and Set nodes
    - Emits standalone TypeScript MCP Server with Zod validation and dryRun guards
    - Runs structural n8n checks and zero-leak secret verification
```

## Package boundaries

- `packages/har-core` has zero Node-only dependencies (`fs`, `path`, `node:crypto`). SHA-256 hashing uses a deterministic synchronous implementation so Node CLI and browser UI produce identical fingerprints.
- `packages/chain-solver` depends only on `har-core` types and returns serializable graph structures (`DependencyGraph`, `EndpointCluster`, `ExpressionTrace`).
- `packages/schema-inferrer` operates strictly on clustered payloads and inferred security schemes.
- `packages/emitters` consumes the solved graph and inferred schemas to generate target artifacts and run post-generation verification.
