# CLI and configuration reference

## Commands

### `har2flow inspect <file.har>`

Parses the `.har` file locally and prints:
- Compression breakdown (raw entries, retained API steps, stripped assets, trackers, preflight checks)
- Redacted secret summary (type, location, salted fingerprint, environment variable mapping)
- Clustered endpoints with role tags (`auth_root`, `csrf_handshake`, `read_query`, `state_mutation`)
- Reconstructed Producer -> Consumer dependency edges

### `har2flow compile <file.har> --out <dir>`

Compiles all targets into `<dir>`:
- `<dir>/workflow.n8n.json`
- `<dir>/openapi.yaml`
- `<dir>/schemas.zod.ts`
- `<dir>/mcp-server/` (`server.ts`, `schemas.ts`, `package.json`, `tsconfig.json`, `.env.example`)
- `<dir>/har2flow.report.json`

### Single-target commands

- `har2flow to-n8n <file.har> [-o workflow.n8n.json]`
- `har2flow to-mcp <file.har> [-o ./mcp-server]`
- `har2flow to-openapi <file.har> [-o openapi.yaml]`

## Flags

| Flag | Description | Default |
| --- | --- | --- |
| `--config <path>` | Load a `har2flow.config.json` profile exported from CLI or web studio | None |
| `--out <dir>` / `-o <path>` | Output file or directory | `./har2flow-out` |
| `--salt <string>` | Custom deterministic salt for secret hashing | Random per run |
| `--keep-options` | Retain `OPTIONS` CORS preflight requests | `false` |
| `--exclude-domain <host>` | Additional domain suffix to strip as noise (repeatable) | None |
| `--include-domain <host>` | Restrict retained traffic to specific domain suffixes (repeatable) | All non-tracker |
| `--name <workflowName>` | Human-readable name for the generated workflow and MCP server | Derived from primary host |
| `--json` | Emit machine-readable JSON summary in `inspect` mode | `false` |

## Configuration file (`har2flow.config.json`)

```json
{
  "name": "erp-billing-portal",
  "keepOptions": false,
  "keepHtmlCsrf": true,
  "keepGraphql": true,
  "includeDomains": [],
  "excludeDomains": ["internal-metrics.example.com"],
  "minTokenLength": 5,
  "minEntropyBits": 2.2
}
```
