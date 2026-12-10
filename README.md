# har2flow

`har2flow` converts recorded browser `.har` captures into chained `n8n` HTTP Request workflows, OpenAPI 3.1 specifications, Zod schemas, and runnable TypeScript MCP servers.

Internal ERPs, vendor portals, and legacy admin dashboards often lack public API documentation. `har2flow` automates the reverse-engineering steps from raw browser traffic:

1. Filters out static assets, fonts, CORS preflight checks, and analytics trackers.
2. Masks cookies, JWTs, API keys, passwords, and personal data using per-session salted SHA-256 fingerprints so token correlation still works without exposing raw secrets.
3. Builds a Producer -> Consumer dependency graph linking response headers, `Set-Cookie` headers, JSON body fields, and HTML CSRF tags to downstream requests, while collapsing `401 -> refresh -> retry` duplicates.
4. Clusters dynamic URL segments (such as `/api/v2/invoices/inv_9182` and `/api/v2/invoices/inv_4401`) into parameterized routes (`/api/v2/invoices/{invoiceId}`).
5. Infers request and response shapes into Zod schemas and OpenAPI 3.1 YAML.
6. Compiles chained `n8n` Workflow JSON (with `form-urlencoded` body mapping and native `httpRequest` pagination options), a standalone TypeScript MCP server with `server.test.ts` and `claude_desktop_config.json`, and an executable `replay.sh` cURL chain.

All parsing, redaction, graph solving, and code generation run locally in Node.js (via the CLI) or completely client-side inside a browser Web Worker on Vercel with IndexedDB session history. User `.har` files never leave the device.

## Repository layout

```text
har2flow/
├── packages/
│   ├── har-core/           HAR 1.2 parser, noise filter, HTML/GraphQL extractor, salted redactor
│   ├── chain-solver/       Producer -> Consumer DAG builder, URL clusterer, expression evaluator
│   ├── schema-inferrer/    Algebraic lattice type join, Zod generator, OpenAPI 3.1 generator
│   └── emitters/           n8n workflow JSON emitter, MCP server emitter, zero-leak security gate
├── apps/
│   ├── cli/                `har2flow` CLI (`inspect`, `compile`, `to-n8n`, `to-mcp`, `to-openapi`)
│   └── web/                Zero-upload Next.js workbench with preloaded sample captures
└── docs/                   Architecture notes, algorithm formulas, and CLI reference
```

## Quick start

Requires Node.js 20 or newer.

```bash
npm install
npm run build
npm test
```

### Run the CLI

```bash
# Inspect noise compression, redacted secrets, and dependency edges
node apps/cli/dist/index.js inspect path/to/session.har

# Compile all artifacts (n8n workflow, MCP server, OpenAPI 3.1, Zod schemas, replay.sh)
node apps/cli/dist/index.js compile path/to/session.har --out ./generated

# Compare two captures to detect added/removed endpoints and schema changes
node apps/cli/dist/index.js diff old-session.har new-session.har

# Emit a single target
node apps/cli/dist/index.js to-n8n path/to/session.har -o workflow.n8n.json
node apps/cli/dist/index.js to-mcp path/to/session.har -o ./mcp-server
node apps/cli/dist/index.js to-openapi path/to/session.har -o openapi.yaml
```

### Run the local web studio

```bash
npm run dev:web
```

Open `http://localhost:3000` to drop a `.har` archive or load one of the three built-in captures (Legacy ERP Invoice Portal, SaaS Admin Dashboard, E-Commerce Fulfillment Backoffice).

## Documentation

- [Architecture overview](docs/architecture.md)
- [Algorithms and formal model](docs/algorithms.md)
- [CLI and configuration reference](docs/cli-reference.md)
- [Security and redaction policy](SECURITY.md)
- [Contributing guide](CONTRIBUTING.md)

## License

MIT
