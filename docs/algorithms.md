# Algorithms and formal model

## 1. Signal-to-noise relevance scoring

For every entry `e_i` in a `.har` archive of `M` entries, `har-core` computes an API relevance weight `W(e_i)`:

```text
W(e_i) = I_api_payload(e_i) * (1 - I_tracker_domain(e_i)) * (1 + alpha * I_mutating(e_i) + beta * I_auth(e_i))
```

Where:
- `I_api_payload(e_i)` is `1` when the request or response carries JSON, form data, GraphQL, or an HTML document containing CSRF markers (`<meta name="csrf-token">` or hidden verification inputs), and `0` for stylesheets, scripts, fonts, images, media, source maps, and `OPTIONS` preflight checks (unless preflight retention is enabled).
- `I_tracker_domain(e_i)` is `1` when the hostname matches telemetry, analytics, ads, or session-replay domains (such as `google-analytics.com`, `sentry.io`, `segment.io`, `doubleclick.net`, `mixpanel.com`, `hotjar.com`, `datadoghq.com`, `posthog.com`), or custom exclusion rules.
- `alpha = 0.5` boosts mutating methods (`POST`, `PUT`, `PATCH`, `DELETE`).
- `beta = 0.5` boosts entries carrying authentication headers or `Set-Cookie` transitions.

Entries with `W(e_i) = 0` are pruned in `O(M)` time.

## 2. Producer -> Consumer token chaining

For each retained response `r_i` at timestamp `t_i`, `chain-solver` extracts scalar values `v` paired with their source path:
- `Set-Cookie` cookie pairs (`cookies.<name>`)
- Response headers (`headers.<name>`)
- Flattened JSON body leaves (`$.data.access_token`, `$.items[0].id`)
- HTML `<meta>` CSRF tags and `<input type="hidden">` tokens

Candidate values pass a length and Shannon entropy check:

```text
H(v) = -sum(p_c * log2(p_c))
```

Values shorter than 4 characters, common booleans or MIME strings, and low-entropy noise are ignored unless the key name signals an identifier or token (`id`, `token`, `csrf`, `session`, `cursor`, `key`). When a secret was masked in `har-core`, matching compares its salted SHA-256 fingerprint `fp_<hex>` instead of plaintext.

For each subsequent request `q_j` (`t_j > t_i`), the solver inspects path segments, query parameters, request headers, request cookies, and request bodies. On match, it selects the closest preceding producer and emits a directed edge `e_i -> e_j` with confidence score and `n8n` expression.

## 3. URL segment variance clustering

Endpoints sharing `(method, origin, pathSegmentCount)` are aligned segment by segment. A segment position becomes a path parameter (such as `{invoiceId}`) when:
- Observed values across sibling requests have cardinality greater than `1` and match identifier shapes (UUID, numeric ID, hex hash, prefixed token like `inv_9182`), or
- A single request segment matches a known identifier pattern and appears as a consumer edge target from an earlier response.

## 4. Algebraic schema lattice join

Repeated JSON payloads for the same clustered endpoint are merged through an associative, commutative type join:

- Identical primitive types retain their tightest format (`uuid`, `datetime`, `date`, `email`, `uri`, `jwt`, `integer`, `number`, `boolean`).
- Distinct string literals up to 8 values collapse into a `z.enum([...])` when observed across multiple samples on identifier/status keys, otherwise widening to `string`.
- Conflicting non-null types widen to a discriminated union (`z.union([...])`).
- Missing object keys in at least one sample become `.optional()`, and observed `null` values add `.nullable()`.
