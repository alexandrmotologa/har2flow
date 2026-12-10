# `har2flow`: Architecture, Engineering & Vercel Deployment Master Plan
> **Recorded Browser Session (`.har`) to Auth-Chain Reconstructor, Zod Schema Inferrer, `n8n` HTTP Workflow & Typed MCP Generator**  
> **Target Positioning:** Senior AI Automation Engineer • Integrations Architect • Agent Tooling Lead  
> **Ecosystem Synergy:** Extends `n8n-enterprise-ai-pack` and `n8nflow-guard` by turning un-documented SaaS portals into deterministic workflows

---

## 1. Executive Summary & Strategic Positioning

### 1.1 The "Portal Without an API" Bottleneck in Automation
AI Automation Engineers routinely encounter legacy ERPs, banking portals, customs dashboards, vendor billing systems, and internal SaaS tools that **have zero public API documentation, zero OpenAPI specs, and zero native `n8n` or MCP integrations**. Automating them today requires hours of brittle manual labor:
1. **Manual DevTools Archaeology**: Engineers inspect hundreds of noisy HTTP requests in Chrome DevTools, trying to separate meaningful JSON API calls from analytics pixels, fonts, and CDN assets.
2. **Dynamic Token & CSRF Correlation Hell**: Real web portals rely on multi-step state chains (e.g., `POST /auth/login` sets `session_id` cookie -> `GET /dashboard` returns `x-csrf-token` meta/header -> `POST /invoices/export` requires both + dynamic `org_id`).
3. **Hardcoded Secret Leaks**: Naive exported cURLs or copied requests accidentally bake live `Authorization` headers, cookies, and personal customer data straight into workflow JSON files.

### 1.2 Differentiation from Existing Portfolio (`0% Overlap`)
- **`toolcraft`**: Requires an **existing OpenAPI 3.0/3.1 or Postman spec** as input; outputs Go MCP servers.
- **`apiscope-extension`**: Real-time Chromium extension for **OWASP security header auditing** and single-request cURL/RestPocket export.
- **`defectflow`**: Captures rolling browser telemetry solely to generate **Jira bug reproduction tickets**.
- **`har2flow`** *(This Project)*: Takes **multi-step recorded browser `.har` captures**, performs **automated noise pruning + dynamic auth/CSRF dependency graph inference + Zod schema synthesis**, and compiles chained multi-node **`n8n` HTTP Request workflows** and **typed MCP tool packs**.

### 1.3 Portfolio, GitHub, `mtlg.site`, `mtlglabs.space` & LinkedIn Positioning
- **Why Recruiter & LinkedIn Signal is High**: Solves one of the top real-world pain points of every automation agency and enterprise AI engineer (*"Client has an internal portal with no API — how do we plug it into n8n and Claude MCP safely?"*).
- **GitHub Metadata Coupling (8–12 Topics)**:
  - *Primary Domain*: `browser-automation`, `har-parser`, `api-reverse-engineering`
  - *Protocols / Formats*: `n8n`, `model-context-protocol`, `openapi`
  - *Engineering Patterns*: `dependency-graph`, `schema-inference`, `secret-redaction`
  - *Stack / Category*: `typescript`, `zod`, `nextjs`

---

## 2. System Architecture

```
+-----------------------------------------------------------------------+
|                       Input Capture Formats                           |
|   Chrome DevTools .har Export | Recorded Fetch Trace | Preset Traces  |
+-----------------------------------------------------------------------+
                                   |
                                   v
+-----------------------------------------------------------------------+
|                    har2flow Reverse-Engineering Core                  |
|                                                                       |
|  +-------------------------+       +-------------------------------+  |
|  | Noise & Asset Filter    |------>| Auth & Secret Redactor        |  |
|  | - Strips JS/CSS/IMG/CDN |       | - Masks Cookies/JWT/API Keys  |  |
|  | - Strips Analytics/Ads  |       | - Extracts {{$env.*}} vars    |  |
|  +-------------------------+       +-------------------------------+  |
|                                                    |                  |
|                                                    v                  |
|  +-----------------------------------------------------------------+  |
|  |           Dynamic Dataflow & Token Dependency Solver            |  |
|  |  - Indexes response JSON fields, Set-Cookie, & response headers |  |
|  |  - Matches occurrences in downstream request headers/URLs/bodies|  |
|  |  - Builds Producer -> Consumer DAG edges with JSONPath bindings |  |
|  +-----------------------------------------------------------------+  |
|                                                    |                  |
|                                                    v                  |
|  +-----------------------------------------------------------------+  |
|  |           Structural Type & Zod Schema Synthesizer              |  |
|  |  - Clusters repeated endpoint hits (e.g. GET /orders/:id)      |  |
|  |  - Infers optionality, enums, UUIDs, ISO dates, numeric bounds  |  |
|  |  - Generates OpenAPI 3.1 + Zod input/output schemas             |  |
|  +-----------------------------------------------------------------+  |
|                         /                       \                     |
|                        v                         v                    |
|  +---------------------------+     +-------------------------------+  |
|  | n8n HTTP Workflow Emitter |     | Typed TS SDK & MCP Generator  |  |
|  | - Chained HTTP Request    |     | - Generates Zod-validated MCP |  |
|  |   nodes with expressions: |     |   server.ts + OpenAPI YAML    |  |
|  |   ={{$json.csrf_token}}   |     | - Safe Read/Write tool tags   |  |
|  +---------------------------+     +-------------------------------+  |
+-------------------------------------|---------------------------------+
                                      |
             +------------------------+------------------------+
             v                                                 v
+-------------------------------+         +-----------------------------+
|  CLI Binary & Exports         |         |  Vercel Interactive Studio  |
|  - `har2flow compile app.har` |         |  - Drop .har / Sample Flows |
|  - Outputs workflow.n8n.json  |         |  - Visual Auth-Chain DAG    |
|  - Outputs mcp-server.ts      |         |  - 1-Click n8n & MCP Export |
+-------------------------------+         +-----------------------------+
```

---

## 3. Mathematical & Algorithmic Formulation

### 3.1 Signal-to-Noise Request Filtering Score
For each HTTP entry $e_i$ in a `.har` archive containing $M$ entries (typically $M = 150 \dots 1,200$), `har2flow` computes an API Relevance Weight $W(e_i)$:

$$W(e_i) = \mathbf{1}_{\text{json\_or\_form}}(e_i) \cdot \left(1 - \mathbf{1}_{\text{tracker\_domain}}(e_i)\right) \cdot \left(1 + \alpha \cdot \mathbf{1}_{\text{mutating}}(e_i) + \beta \cdot \mathbf{1}_{\text{auth\_header}}(e_i)\right)$$

Entries with $W(e_i) = 0$ (CSS, fonts, PNG/SVG, telemetry domains like `google-analytics`, `sentry`, `segment`, `doubleclick`) are pruned cleanly in $O(M)$ time.

### 3.2 Producer-Consumer Value Flow Graph (Token & ID Chaining)
This is the core algorithmic differentiator of `har2flow`:
1. For every retained response $r_i$ at timestamp $t_i$, flatten all emitted scalar tokens $\mathcal{V}_{\text{out}}(r_i) = \{(v, \text{sourcePath}(v))\}$ spanning `Set-Cookie` pairs, response headers (`x-csrf-token`, `etag`), and JSON body leaves (`data.access_token`, `user.id`, `invoice_uuid`) where $|v| \ge 6$ and $v$ is non-trivial (entropy $H(v) > 2.5$ bits/char).
2. For every subsequent request $q_j$ ($t_j > t_i$), inspect URL path segments, query parameters, headers, and JSON request body values $\mathcal{V}_{\text{in}}(q_j)$.
3. Whenever $v \in \mathcal{V}_{\text{out}}(r_i) \cap \mathcal{V}_{\text{in}}(q_j)$, create a directed dependency edge $e_i \xrightarrow{\text{JSONPath}} e_j$ selecting the closest preceding producer $i$.
4. Emit dynamic wiring expressions natively in `n8n` syntax (e.g., `={{ $('Step_1_Login').item.json.data.access_token }}`) and TypeScript parameter bindings.

### 3.3 Endpoint Path Parameterization & Zod Schema Inference
Repeated calls such as `GET /api/v2/invoices/inv_9182` and `GET /api/v2/invoices/inv_4401` are grouped using segment variance clustering:
- Segments matching UUIDv4, numeric IDs, or prefixed tokens (`inv_*`, `cus_*`) with cardinality $> 1$ across structurally identical sibling URLs collapse into `/api/v2/invoices/{invoiceId}`.
- Response JSON payloads across samples merge via a lattice join $\bigsqcup$ inferring `z.string().uuid()`, `z.string().datetime()`, `z.number()`, `z.enum([...])`, or `.nullable().optional()` automatically.

---

## 4. Component Design & Subsystems

### 4.1 `.har` Streaming Parser & Redactor (`packages/har-core`)
- Runs in both Node.js CLI and **100% client-side inside browsers** (no private `.har` files ever need to leave the user's browser on Vercel!).
- Privacy-First Secret Redactor: Automatically detects JWTs, Bearer tokens, passwords, email addresses, and credit card patterns; replaces literal values in exported `n8n` / MCP templates with `{{$credentials...}}` or `${API_TOKEN}` while maintaining structural token tracking via salted SHA-256 hashes during dependency graph linking!

### 4.2 Dependency Chain Solver & URL Clusterer (`packages/chain-solver`)
- Builds the visual auth/token/ID dependency DAG.
- Marks **Auth Roots** (login/token endpoints), **Read Queries** (idempotent `GET`), and **State Mutations** (`POST`/`PUT`/`DELETE` tagged with safety confirmations).

### 4.3 Multi-Target Code & Workflow Emitters (`packages/emitters`)
- **`n8n` Workflow Emitter**: Outputs complete, valid `n8n` Workflow JSON containing Manual/Webhook Trigger -> Login HTTP Node -> Token Extraction Set Node -> Target API HTTP Nodes -> Error Branch.
- **OpenAPI 3.1 + Zod + MCP Emitter**: Generates clean OpenAPI spec YAML, strict Zod schemas, and a standalone runnable TypeScript MCP server (`tools/list`, `tools/call` with dry-run flag for mutations).

---

## 5. Dual Deployment Strategy: CLI + Zero-Upload Browser Vercel Studio

### 5.1 Privacy-First Browser Execution on Vercel (`apps/web`)
Enterprise engineers are reluctant to upload `.har` files containing production session cookies to third-party servers. **`har2flow` executes the entire `.har` parsing, PII/secret redaction, dependency DAG linking, and `n8n`/MCP codegen 100% client-side in TypeScript/WASM inside the browser on Vercel!**
- Zero server storage of user `.har` traffic — prominently displayed as a **"100% Local Browser Processing — Your `.har` never leaves your device"** trust badge.

### 5.2 Interactive Vercel Workbench Features (`apps/web`)
- **Preloaded Realistic Sample `.har` Traces** (test in 1 click without needing your own `.har`):
  1. *Legacy ERP Invoice & Payment Portal* (Session Cookie + HTML Meta CSRF + Invoice Export)
  2. *SaaS Admin Dashboard* (OAuth Refresh Token -> Workspace Lookup -> Seat Provisioning Mutation)
  3. *E-Commerce Order Fulfillment Backoffice* (Bearer JWT -> Cursor Pagination -> Tracking Number Update)
- **Workbench Views**:
  - **Cleaned Endpoint Timeline**: Shows exact noise compression stats (e.g., *"248 raw requests -> 6 core API steps, 97.5% noise stripped, 4 secrets redacted"*).
  - **Interactive Auth-Chain DAG**: Visualizes green/amber dependency arrows (`access_token` -> Authorization header, `invoiceId` -> Path param).
  - **Export Tabs**: `n8n Workflow JSON` (1-click Copy/Download), `MCP Server + Zod` (TypeScript zip/copy), `OpenAPI 3.1 Spec`.
- **UI & Craft Guarantees**:
  - Zero horizontal overflow across `320px`, `375px`, `768px`, `1024px`, `1440px`, `1920px`.
  - Strict `white-space: nowrap; flex-shrink: 0;` on all HTTP method badges (`GET`, `POST`, `PUT`), filter toggles, tabs, and export CTAs.
  - Full `accesslumens` WCAG AA keyboard and contrast compliance.

---

## 6. Portfolio, `mtlg.site`, `mtlglabs.space`, Resume & LinkedIn Rollout

### 6.1 Integration into `mtlg.site` & `mtlglabs.space`
- Add under `devtools` / `ai` in `projects.json`:
  - `catPill`: `"Session-to-Workflow & MCP Compiler"`
  - `tagsLabs`: `["n8n Workflows", "MCP", "HAR Reverse-Eng", "Zod", "AI Automation"]`
  - `demoUrl`: `"https://har2flow.vercel.app"`

### 6.2 LinkedIn 40-Second Viral Demo Script
1. Drag a 250-request browser `.har` file onto the Vercel studio (`0 uploads`, local processing).
2. Watch telemetry/images collapse from 250 requests down to 5 clean API steps while cookies/JWTs turn into masked `${VAR}` tokens.
3. Click on a glowing dependency edge showing how `csrf_token` flows from Step 1 into Step 3.
4. Click **Export n8n Workflow JSON** + **Paste into n8n**, and simultaneously show the generated **Claude MCP Server** snippet.

---

## 7. Directory Structure

```
B:\workgit\har2flow\
├── packages/
│   ├── har-core/                    # Streaming .har parser, noise filter, salted hash PII redactor
│   ├── chain-solver/                # Producer-consumer token/ID DAG builder & URL clustering
│   ├── schema-inferrer/             # Lattice JSON schema merger -> Zod & OpenAPI 3.1 generator
│   └── emitters/                    # n8n Workflow JSON emitter & TypeScript MCP server emitter
├── apps/
│   ├── cli/                         # `har2flow` CLI (`inspect`, `to-n8n`, `to-mcp`, `to-openapi`)
│   └── web/                         # Vercel React 19 / Next.js client-side zero-upload workbench
│       ├── components/              # Dropzone, Compression Banner, Dependency DAG, Code Tabs
│       └── samples/                 # 3 realistic synthetic .har archives (ERP, SaaS Admin, E-Com)
├── tests/                           # Dependency linking tests, redaction tests, Playwright E2E
├── .github/workflows/ci.yml
├── vercel.json
├── package.json
├── README.md
└── MASTER_PLAN.md
```

---

## 8. Implementation & Verification Roadmap

1. **Phase 1 — `.har` Parser & Salted-Hash Secret Redactor**: Implement streaming HAR ingestion, domain/MIME noise filtering, and non-destructive secret masking preserving cross-request correlation.
2. **Phase 2 — Producer-Consumer Dependency Graph & URL Clusterer**: Implement token/cookie/ID matching across timestamps and path parameter clustering.
3. **Phase 3 — Schema Inference & Dual Emitters**: Implement lattice type inference -> OpenAPI 3.1 + Zod + chained `n8n` Workflow JSON + runnable MCP TypeScript server.
4. **Phase 4 — Client-Side Vercel Studio & CLI**: Build zero-upload React 19 / Next.js workbench with visual auth DAG and 3 rich sample `.har` captures; audit responsiveness (`320px`–`1920px`) and WCAG AA.
5. **Phase 5 — Verification & Deployment**: Pass 100% Vitest + Playwright E2E suites, validate exported `n8n` JSONs via `n8nflow-guard` schema checks, deploy to Vercel, update `mtlg.site` / `mtlglabs.space` (screenshots/GIF in final stage).

---

## 9. Architectural Enhancements & Extended Scope

Beyond the baseline pipeline, `har2flow` implements five additional engineering capabilities to handle real-world enterprise portals:

1. **HTML Meta & Hidden Form CSRF Extraction (`har-core` + `chain-solver`)**: Legacy ERPs and server-rendered admin panels often deliver CSRF tokens inside `<meta name="csrf-token" content="...">` or `<input type="hidden" name="_token" value="...">` rather than JSON responses. The parser extracts these tokens alongside `Set-Cookie`, response headers, and JSON body leaves, and emits n8n extraction rules (or regex/HTML extractor expressions) automatically.
2. **GraphQL Operation Clustering (`har-core` + `chain-solver`)**: Requests to `POST /graphql` are inspected for `operationName` and query root fields (`query` vs `mutation`), preventing unrelated GraphQL calls from merging into a single generic endpoint.
3. **Zero-Leak Security Gate (`har-core` + `emitters`)**: Before emitting `n8n` JSON, MCP TypeScript code, or OpenAPI specs, a deterministic verifier scans every generated artifact for residual JWTs, unmasked `Cookie`/`Authorization` literals, email addresses, and broken `n8n` node references.
4. **Interactive Chain Expression Evaluator (`chain-solver` + `apps/web`)**: Evaluates each inferred `n8n` expression (`={{ $('Step_1_...').item.json... }}`) against the captured session payloads so engineers can inspect both the symbolic wiring and the redacted resolved token flow before importing into n8n.
5. **Portable `har2flow.config.json` Profile (`har-core` + `apps/cli` + `apps/web`)**: Filter toggles, custom domain exclusion/inclusion rules, and minimum token entropy thresholds can be exported from the browser workbench as `har2flow.config.json` and passed directly to the CLI (`har2flow compile session.har --config har2flow.config.json`) in CI pipelines.

---

## 10. Granular Execution Checklist

### Step 1: Repository, Documentation & Monorepo Foundation
- [x] Initialize git repository (`main`) and public GitHub repo (`alexandrmotologa/har2flow`) with coupled About description and 12 topics across 4 dimensions.
- [x] Configure npm workspaces (`packages/*`, `apps/*`), shared `tsconfig.base.json`, Vitest workspace config, `.gitignore`, MIT `LICENSE`, `vercel.json`, and GitHub Actions CI.
- [x] Author humanized `README.md`, `CONTRIBUTING.md`, `SECURITY.md`, and `docs/` (`architecture.md`, `algorithms.md`, `cli-reference.md`).

### Step 2: `packages/har-core`
- [x] Strict HAR 1.2 Zod/TypeScript parser with malformed-entry recovery and timing normalization.
- [x] Signal-to-noise relevance scoring $W(e_i)$ covering static assets, MIME types, CORS preflight, and tracker/telemetry domain lists + custom rules.
- [x] Synchronous pure-TS SHA-256 salted-hash redactor (`fp_<hex>`) masking Bearer/JWT/Cookies/CSRF/API keys/passwords/emails/cards while preserving cross-request token equality.
- [x] HTML meta/hidden-input CSRF extractor and GraphQL operation detector.
- [x] Comprehensive Vitest suite for noise compression (>=95% on realistic captures), secret masking, and fingerprint equivalence.

### Step 3: `packages/chain-solver`
- [x] Producer value indexer (`Set-Cookie`, headers, JSONPath leaves, HTML meta/hidden inputs) with Shannon entropy $H(v)$ filtering and trivial-value exclusions.
- [x] Consumer matcher across URL path segments, query params, headers, cookies, and JSON/form bodies with closest-preceding-producer resolution.
- [x] Segment variance URL clusterer (`/invoices/inv_9182` + `/invoices/inv_4401` -> `/invoices/{invoiceId}`) + endpoint role classification (`auth_root`, `csrf_handshake`, `read_query`, `state_mutation`).
- [x] Live `n8n` expression evaluator and pagination cursor detector.
- [x] Vitest unit & integration suite covering multi-step ERP, OAuth SaaS, and E-Commerce fulfillment chains.

### Step 4: `packages/schema-inferrer`
- [x] Algebraic lattice type join across multiple samples (`null`, `boolean`, `integer`, `number`, `string` formats `uuid`/`datetime`/`date`/`email`/`uri`/`jwt`, `enum`, `array`, `object`, optional/nullable).
- [x] Zod TypeScript code generator (`schemas.zod.ts`) with inferred request/response types.
- [x] OpenAPI 3.1.0 YAML & JSON generator with inferred `securitySchemes` (`bearerAuth`, `cookieAuth`, `apiKeyAuth`).
- [x] Vitest tests for lattice convergence, enum inference, optionality, and OpenAPI 3.1 validity.

### Step 5: `packages/emitters`
- [x] `n8n` Workflow JSON emitter (`manualTrigger`, chained `httpRequest` v4.2, `set` v3.4 token extractors, `stickyNote`, error branch, credential/env placeholders).
- [x] `n8n` structural validator + Zero-Leak security scanner.
- [x] Runnable TypeScript MCP Server generator (`server.ts`, `schemas.ts`, `package.json`, `tsconfig.json`, `.env.example`) with automatic `ensureAuthenticated()` session/CSRF chain and `dryRun` safety guard on mutations.
- [x] Vitest verification ensuring generated MCP TypeScript compiles cleanly with `tsc --noEmit` and emitted `n8n` JSON passes structural & zero-leak gates.

### Step 6: `apps/cli` & Realistic Sample Archives
- [x] Node.js CLI (`har2flow`) implementing `inspect`, `compile`, `to-n8n`, `to-mcp`, and `to-openapi` with `--config`, `--out`, `--salt`, `--keep-options`, `--exclude-domain` flags.
- [x] Deterministic sample HAR builder + 3 rich `.har` files (200+ entries each: Legacy ERP Invoice Portal, SaaS Admin Dashboard, E-Commerce Fulfillment Backoffice).

### Step 7: `apps/web` (Vercel Zero-Upload Workbench)
- [x] Next.js App Router client-side studio with zero server upload of `.har` payloads.
- [x] Drag-and-drop `.har` ingestion + 1-click sample loader + filter/config tuning controls.
- [x] Compression & Zero-Leak audit banner + Redaction Inspector drawer.
- [x] Interactive Auth-Chain DAG visualization (SVG + keyboard-navigable nodes/edges + live expression evaluator).
- [x] Endpoint Timeline & Parameterized Schema Inspector + Multi-target Export Tabs (`n8n Workflow`, `MCP Server + ZIP`, `OpenAPI 3.1`, `Zod Schemas`, `har2flow.config.json`).
- [x] Responsive (`320px` to `1920px`), `white-space: nowrap; flex-shrink: 0;` buttons/tabs/badges, WCAG AA accessibility audit (`accesslumens` 100/100), and interactive browser verification.

### Step 8: Final Verification & GitHub Sync
- [x] Run full workspace typecheck, Vitest unit/integration suite, and Next.js production build.
- [x] Commit cleanly using Conventional Commits and push all changes to `alexandrmotologa/har2flow`.
