# Security policy

## Client-side execution model

The web studio (`apps/web`) executes `.har` parsing, secret redaction, dependency graph reconstruction, and code generation locally in the browser. No `.har` file content is uploaded to backend API routes or third-party servers.

## Secret redaction guarantees

`packages/har-core` masks sensitive headers, cookies, query strings, and JSON body values before downstream emitters serialize output:

- `Authorization` tokens (`Bearer`, `Basic`, `Api-Key`)
- Session and CSRF cookies (`session_id`, `JSESSIONID`, `PHPSESSID`, `XSRF-TOKEN`, `connect.sid`, and matched `Set-Cookie` pairs)
- JSON Web Tokens (`eyJ...`) in any location
- Credential fields (`password`, `secret`, `client_secret`, `apiKey`, `token`, `pin`)
- Email addresses and credit card numbers matching Luhn validation

Redacted values are replaced with environment variable references (`{{$env.*}}` in n8n, `process.env.*` in MCP) while retaining a per-session salted SHA-256 fingerprint (`fp_<hex>`) internally so Producer -> Consumer graph linking still succeeds.

## Zero-leak gate

`packages/emitters` runs an automated scanner over every compiled artifact before export. It blocks output if an unmasked JWT, raw `Cookie` header literal, or broken node expression appears in generated `n8n` JSON or MCP TypeScript files.

## Reporting vulnerabilities

If you find a redaction bypass or security issue, open a private security advisory on GitHub rather than posting real captured tokens in a public issue.
