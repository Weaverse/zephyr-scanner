# API Contract — Agent Ready scanner

Base URL (prod): `https://api.isyourstoreagentready.com` (`https://api.zephyr.build` still routes to the same Worker)
Base URL (dev): `http://localhost:8787`

All responses are JSON unless noted. CORS open to all origins.

The OpenAPI 3.1 description is at `https://isyourstoreagentready.com/openapi.json` (`packages/discovery/src/openapi.ts`); `apps/api/test/openapi.test.ts` checks that it and the API's routes match.

---

## `GET /`

Service info.

**Response 200:**
```json
{
  "name": "agent-ready-scanner",
  "version": "0.3.0",
  "description": "Is your store agent-ready?",
  "endpoints": ["/scan?url=https://example.com", "/scan/latest/{domain}", "/badge/{domain}.svg", "/leaderboard", "...", "POST /mcp"],
  "docs": "https://github.com/Weaverse/isyourstoreagentready"
}
```

---

## `GET /scan`

Return a scan of the store from the last hour, or run one.

### Query params

| Name | Type | Required | Default | Description |
|---|---|---|---|---|
| `url` | string | yes | — | Store domain or URL. Only the hostname is used; the scan always targets `https://{hostname}/`. |
| `fresh` | boolean | no | `false` | Skip the 1h cache and run a new scan (rate-limited). |

The hostname must look like a public store domain: letters, digits and hyphens in dot-separated labels with an alphabetic TLD. IP addresses, single labels (`null`), ports, credentials, reserved names (`example.com`, `*.test`, `localhost`) and junk such as `allbirds.com&quot` are rejected with 400 before any request is made or anything is recorded.

### Errors

| Status | Body | Cause |
|---|---|---|
| 400 | `{ "error": "missing url query param" }` | No `url` |
| 400 | `{ "error": "invalid url" }` | Not a plausible store hostname |
| 429 | `{ "error": "rate limit exceeded", "retryAfter": 1234 }` | >10 fresh scans per IP per hour |
| 429 | `{ "error": "scan rate-limited for this URL", "retryAfter": 240 }` | Same store scanned in the last 5 minutes |

A 429 also sends `Retry-After` with the same number of seconds. Browsers hide that header from cross-origin scripts (the API doesn't list it in `Access-Control-Expose-Headers`), so browser clients read `retryAfter` from the body. The website's result page does this, and tells the two limits apart by `error`.

### Response 200

```json
{
  "target": "https://scoutshop.com",
  "scannedAt": "2026-05-21T00:00:00.000Z",
  "meta": {
    "apiVersion": "0.3.0",
    "methodology": "v2.1",
    "checksCovered": 18,
    "checksTotal": 18,
    "limitedCoverage": false,
    "cached": false,
    "durationMs": 4321
  },
  "score": {
    "overall": 78,
    "grade": "B",
    "passed": 11,
    "total": 14,
    "unscored": 1,
    "incomplete": false,
    "categories": [
      { "category": "discoverability", "score": 90, "passed": 3, "total": 3, "unscored": 0 },
      { "category": "content",         "score": 50, "passed": 1, "total": 2, "unscored": 0 },
      { "category": "commerce",        "score": 70, "passed": 4, "total": 5, "unscored": 0 },
      { "category": "product-data",    "score": 100,"passed": 3, "total": 3, "unscored": 0 },
      { "category": "checkout",        "score": 0,  "passed": 0, "total": 1, "unscored": 1 }
    ]
  },
  "results": [
    {
      "id": "robots-txt",
      "name": "robots.txt allows AI agents",
      "category": "discoverability",
      "severity": "important",
      "passed": true,
      "score": 100,
      "detail": "All 11 AI search and user-triggered agents may crawl / and /products/. Sitemap line: yes.",
      "evidence": {
        "status": 200,
        "sitemapLine": true,
        "agents": [{ "agent": "OAI-SearchBot", "operator": "OpenAI", "purpose": "search", "allowed": true, "group": "*" }]
      },
      "durationMs": 142
    },
    {
      "id": "cart-permalink",
      "name": "Cart permalink hands off to checkout",
      "category": "checkout",
      "severity": "important",
      "passed": false,
      "score": 0,
      "unscored": "rate-limited",
      "detail": "Couldn't check: https://scoutshop.com/sitemap.xml answered HTTP 429 (too many requests). This check is left out of the score.",
      "fixHint": "Rescan later. If your store keeps rate-limiting this scanner, AI agents may hit the same limit.",
      "durationMs": 310
    }
  ]
}
```

`meta.methodology` is the scoring methodology (`"v2.1"` since Dec 2026, after `"v2"` earlier that month; absent on older stored scans, which used v1). `score.total` counts scored checks; `score.unscored` counts checks left out (see below). Checks with severity `info` (emerging protocols) are in `results` but never in any score or count. `score.categories` lists only categories with at least one scored check. `score.incomplete` is true when less than half of the possible weight could be scored; such scans are returned and cached but not written to the leaderboard, badge or OG image.

### Per-check result schema

```ts
{
  id: string;                       // stable id, e.g. "robots-txt"
  name: string;                     // human label
  category: "discoverability" | "content" | "commerce" | "product-data" | "checkout";
  severity: "critical" | "important" | "nice-to-have" | "info";
  passed: boolean;
  score: number;                    // 0-100
  detail: string;                   // human-readable summary
  evidence?: Record<string, unknown>; // raw findings for the UI to render
  fixHint?: string | null;          // markdown-ready remediation guidance
  unscored?: "rate-limited" | "blocked" | "unreachable" | "no-sample" | "runtime-only" | "password" | "error";
  durationMs: number;
}
```

`unscored` is set when the scanner couldn't evaluate the check, so it says nothing about the store: the store answered HTTP 429 (or 503 with `Retry-After`), refused with 401/403 or a bot challenge page, the request failed or timed out, there was nothing to test with (for example no product variant), the signal only appears after the page's JavaScript runs (`runtime-only`), the Shopify store behind the storefront shows a password page that Shopify Catalog eligibility counts (`password`; a storefront password counts once, there), or the check itself threw. Unscored results have `passed: false` and `score: 0` but are left out of every total. A 401/403 whose body is JSON is the store's own answer (for example Hydrogen's `{"error":"Shopify UCP profile unavailable"}`) and is judged normally.

---

## `GET /scan/latest/{domain}`

The latest stored scan for a domain, in the same shape as `GET /scan`. Never runs a scan; result pages on the website read this endpoint, so crawlers visiting them don't trigger scans.

| Status | Body | Cause |
|---|---|---|
| 200 | scan | Latest visible, complete scan of any methodology (KV by ID, then R2); if none exists, a cached scan from the last hour |
| 400 | `{ "error": "invalid domain" }` | Not a plausible store hostname |
| 404 | `{ "error": "no scan for domain" }` | No stored result available |

---

## `GET /badge/{domain}.svg`

Returns an SVG badge of the most recent cached score for `domain`.

- Cache-Control: `public, max-age=3600`
- Returns 404 if domain has never been scanned

**Visual:**
```
┌─────────────┬─────────┐
│ agent ready │  A 92   │   (green/yellow/red by grade)
└─────────────┴─────────┘
```

**Embed:**
```html
<a href="https://isyourstoreagentready.com/scan/scoutshop.com">
  <img src="https://api.isyourstoreagentready.com/badge/scoutshop.com.svg"
       alt="Agent readiness: A 92" />
</a>
```

`https://isyourstoreagentready.com/badge/{domain}.svg` (the URL in snippets copied before Dec 2026) serves the same badge through the website.

---

## `GET /leaderboard`

Each domain's latest visible, complete scan in the selected period, from `2026-12-03T09:42:00.000Z` onward (the start of scoring v2). The cutoff also applies to `all` and every category. Sorting by category does not change the overall `score` field. A v1-only store stays eligible for nightly rescans and appears again after a complete scan.

### Query params

| Name | Type | Default | Description |
|---|---|---|---|
| `category` | string | — | Filter by category. Omit for overall. |
| `limit` | number | 50 | Max 100 |
| `period` | `"7d" \| "30d" \| "all"` | `"30d"` | Time window |

### Response 200

```json
{
  "period": "30d",
  "category": null,
  "entries": [
    { "rank": 1, "domain": "example.com", "score": 95, "grade": "A", "scannedAt": "2026-12-04T02:10:00.000Z" }
  ]
}
```

---

## `POST /mcp`

MCP server over Streamable HTTP, stateless: one JSON-RPC message per POST, answered with `application/json`; a notification gets `202`. No sessions and no event streams (`GET /mcp` is `405`). No sign-in. Server card: `https://isyourstoreagentready.com/.well-known/mcp/server-card.json`.

- **Protocol versions:** `2026-07-28` (version in each request's `_meta`, `server/discover`, the `MCP-Protocol-Version`, `Mcp-Method` and `Mcp-Name` headers checked against the body) and `2025-11-25`, `2025-06-18` and `2025-03-26` (`initialize` handshake).
- **Tools** (`packages/discovery/src/mcp.ts`), each returning JSON as text and as `structuredContent`:
  - `get_store_result` `{ domain }`: the latest stored scan, as `GET /scan/latest/{domain}` reads it, without evidence. Never scans.
  - `scan_store` `{ domain, fresh? }`: the same as `GET /scan`, with the same cache and limits; a limited call is a tool error with `error` and `retryAfter`.
  - `get_leaderboard` `{ period?, category?, limit? }`: the same as `GET /leaderboard`.
- **Errors:** a body that isn't JSON is `400` (`-32700`); a batch or a message that isn't JSON-RPC 2.0 is `400` (`-32600`); an unknown tool is `-32602`. For `2026-07-28`, a missing or mismatched header is `400` (`-32020`), an unsupported version is `400` (`-32022`, with `data.supported`), and an unknown method is `404` (`-32601`).

---

## Caching and storage

- KV `cache:{sha256(https://{host}/)}` → 1h TTL; `fresh=true` bypasses it and writes a new entry
- KV `scan:{id}` → 1 week; R2 `reports/{yyyy}/{mm}/{dd}/{id}.json` keeps every scan
- D1 `scans` → one row per complete scan; feeds the leaderboard, `/scan/latest/{domain}`, badges and OG images
- Badges, OG images and `/scan/latest` read stored scans and never scan
- Store share PNGs (`/og/{domain}.png`) send `Cache-Control: public, max-age=86400`. Their R2 keys include the design version and scan ID. The object's one-year `Cache-Control` metadata is not an R2 deletion timer.
- Store SVGs and both leaderboard share formats send `Cache-Control: public, max-age=3600` and are rendered on request. The site includes the design version in the share image URL so a new preview need not reuse the previous design's HTTP cache entry. Existing URLs remain valid.
- Nightly rescans cover visible domains, including those with only v1 rows, and subscribed domains. Between 02:00 and 05:00 UTC, each store gets a first slot and, only for an incomplete scan or a scan that ran out of time, one retry slot at least an hour later. See [the schedule and capacity](./deployment.md#nightly-rescans).
- At 05:15 UTC change detection reads that night's stored report by ID. A missing or incomplete report, or a scored check that was rate-limited, blocked or unreachable, leaves the history unchanged and sends no email. It never substitutes an older ranking or runs another scan. A conclusive scan with a new `SCORING_REVISION` or different set of scored checks sets a new baseline quietly. Otherwise the existing score and critical-check alert rules apply. KV `cron:alert-baseline:{domain}` holds the scoring revision and scored check IDs.

## Outbound requests (scanner to store)

- `User-Agent: AgentReadyBot/{API_VERSION} (+https://isyourstoreagentready.com)`; the Markdown check sends `Accept: text/markdown`
- Checks share requests within a scan. A visitor scan allows 4 in flight; a scheduled scan sends one at a time with a 250 ms gap. Individual requests time out after 8 seconds.
- A 429 pauses the scan for its `Retry-After` (1 second when absent, at most 3 seconds): no queued request is sent until the pause ends, requests already in flight finish, and the URL is retried once. A longer `Retry-After` is not retried. Pauses add up to at most 6 seconds per scan; after that a 429 isn't retried. Checks left with a 429 are unscored
- The cart permalink check requests `/cart/{variant_id}:1` for a real variant from the sampled product page with `redirect: manual`; a redirect to a cart or checkout URL is a pass
- No Cloudflare edge cache hint: its cache key ignores `Accept`, so a cached HTML homepage could answer the Markdown probe

## Rate limiting

- 10 fresh scans / IP / hour, and 1 fresh scan / store / 5 minutes (KV counters)
- The IP is `CF-Connecting-IP`. The website calls `/scan` from the visitor's browser so each visitor gets their own quota: a request from a Worker or Pages Function to another zone carries Cloudflare's shared Workers address instead ([Cloudflare docs](https://developers.cloudflare.com/fundamentals/reference/http-headers/#cf-connecting-ip-in-worker-subrequests))
- Cached responses don't count against the budget
- The MCP `scan_store` tool runs the same code, so its scans count against the caller's same hourly quota
- `X-Agent-Ready-Internal: {INTERNAL_SECRET}` bypasses both for internal HTTP callers such as the seed script. Nightly rescans call the scanner directly.
