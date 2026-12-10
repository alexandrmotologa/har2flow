<p align="center">
  <img src="docs/images/logo.png?raw=true" alt="har2flow Logo" width="130" style="border-radius: 24px;" />
</p>

<h1 align="center">har2flow</h1>

<p align="center">
  <a href="https://github.com/alexandrmotologa/har2flow/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/alexandrmotologa/har2flow/ci.yml?branch=main&label=CI" alt="CI" /></a>
  <img src="https://img.shields.io/badge/TypeScript-5.7-3178C6" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Next.js-15-000000" alt="Next.js" />
  <img src="https://img.shields.io/badge/License-MIT-22c55e" alt="MIT License" />
</p>

`har2flow` converts recorded browser `.har` captures, Chrome DevTools `fetch()` snippets, and `curl` commands into chained `n8n` HTTP Request workflows, OpenAPI 3.1 specifications, Zod schemas, `replay.sh` scripts, and runnable TypeScript MCP servers.

Internal ERPs, vendor portals, and legacy admin dashboards often lack public API documentation. `har2flow` automates the reverse-engineering steps from raw browser traffic:

1. Filters out static assets, fonts, CORS preflight checks, and analytics trackers.
2. Masks cookies, JWTs, API keys, passwords, and personal data using per-session salted SHA-256 fingerprints so token correlation still works without exposing raw secrets.
3. Builds a Producer -> Consumer dependency graph linking response headers, `Set-Cookie` headers, JSON body fields, and HTML CSRF tags to downstream requests, while collapsing `401 -> refresh -> retry` duplicates.
4. Clusters dynamic URL segments (such as `/api/v2/invoices/inv_9182` and `/api/v2/invoices/inv_4401`) into parameterized routes (`/api/v2/invoices/{invoiceId}`).
5. Infers request and response shapes into Zod schemas and OpenAPI 3.1 YAML.
6. Compiles chained `n8n` Workflow JSON (with `form-urlencoded` body mapping and native `httpRequest` pagination options), a standalone TypeScript MCP server with `server.test.ts` and `claude_desktop_config.json`, and an executable `replay.sh` cURL chain.

All parsing, redaction, graph solving, and code generation run locally in Node.js (via the CLI) or completely client-side inside a browser Web Worker on Vercel with IndexedDB session history. User `.har` files never leave the device.

## Interactive demo

![har2flow interactive workbench demo](docs/images/har2flow_demo.gif)

## Interface views

| Desktop Workbench (ERP Invoices) | Auth Dependency Graph & Minimal Slice |
| --- | --- |
| ![Desktop workbench](docs/images/workbench_desktop.png) | ![Dependency graph and inspector](docs/images/dag_inspector.png) |

| Typed MCP Server & Claude Config Export | Mobile Responsive Layout (375px) |
| --- | --- |
| ![MCP server and config export](docs/images/mcp_export.png) | ![Mobile workbench](docs/images/workbench_mobile.png) |

## Repository layout

```text
har2flow/
├── packages/
│   ├── har-core/           HAR 1.2 parser, noise filter, HTML/GraphQL extractor, salted redactor, cURL/Fetch paste parser
│   ├── chain-solver/       Producer -> Consumer DAG builder, URL clusterer, 401 refresh detector, diff engine
│   ├── schema-inferrer/    Algebraic lattice type join, Zod generator, OpenAPI 3.1 generator
│   └── emitters/           n8n workflow JSON emitter, MCP server + test emitter, cURL replay emitter, zero-leak gate
├── apps/
│   ├── cli/                `har2flow` CLI (`inspect`, `compile`, `diff`, `to-n8n`, `to-mcp`, `to-openapi`)
│   └── web/                Zero-upload Next.js workbench with Web Worker, IndexedDB history, and sample captures
└── docs/                   Architecture notes, algorithm formulas, CLI reference, and visual assets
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

Open `http://localhost:3000` to drop a `.har` archive, paste DevTools `fetch()`/`curl` commands with `Ctrl+V`, or load one of the three built-in captures (ERP Invoices, SaaS Admin, E-Commerce Ops).

## Documentation

- [Architecture overview](docs/architecture.md)
- [Algorithms and formal model](docs/algorithms.md)
- [CLI and configuration reference](docs/cli-reference.md)
- [Security and redaction policy](SECURITY.md)
- [Contributing guide](CONTRIBUTING.md)

## License

MIT
