# Deployment

All infra lives in **Cloudflare** under the Weaverse account. Single-vendor on
purpose: Workers (API), Pages (web), KV (cache), R2 (reports), D1 (leaderboard).

## Domains

| Domain          | Points to                  | Service          |
|-----------------|----------------------------|------------------|
| `isyourstoreagentready.com`  | Cloudflare Pages (`apps/web`) | Landing + result UI |
| `api.isyourstoreagentready.com` | Cloudflare Workers (`apps/api`) | Scan engine |
| `weaverse.ai`   | (later) Weaverse marketing | — |
| `weaverse.io`   | Existing Weaverse site     | — |

The old hosts stay attached: `zephyr.build` and `www.zephyr.build` redirect to `isyourstoreagentready.com` with a 301 (`apps/web/src/lib/redirect.ts`), and `api.zephyr.build` still routes to the API Worker (`apps/api/wrangler.toml`). Badges already embedded on stores load from them.

**DNS setup:**
1. Add `isyourstoreagentready.com` to the Weaverse Cloudflare account as a zone.
2. Set nameservers at the registrar to Cloudflare's.
3. Pages domain `isyourstoreagentready.com` + `www.isyourstoreagentready.com` → automatic A/CNAME records.
4. Workers custom domain `api.isyourstoreagentready.com` → automatic AAAA record when the Worker deploys with the route in `wrangler.toml`.

## Cloudflare resources to create

Before first deploy, create these in the Weaverse account dashboard or via wrangler:

```bash
# KV — scan result cache + shareable scan URLs
wrangler kv:namespace create SCANS
wrangler kv:namespace create SCANS --preview  # for dev

# R2 — long-term storage of full reports + generated assets
wrangler r2 bucket create zephyr-reports

# D1 — leaderboard + scan history
wrangler d1 create zephyr
wrangler d1 execute zephyr --file=./apps/api/migrations/0001_init.sql
```

Capture all IDs returned by these commands — they go into `wrangler.toml`.

## `apps/api/wrangler.toml`

```toml
name = "zephyr-scanner-api"
main = "src/index.ts"
compatibility_date = "2025-01-01"
compatibility_flags = ["nodejs_compat"]

# Custom domains (after first deploy + DNS)
routes = [
  { pattern = "api.isyourstoreagentready.com", custom_domain = true },
  { pattern = "api.zephyr.build", custom_domain = true }
]

[[kv_namespaces]]
binding = "SCANS"
id = "<from `wrangler kv:namespace create SCANS`>"
preview_id = "<from --preview>"

[[r2_buckets]]
binding = "REPORTS"
bucket_name = "zephyr-reports"

[[d1_databases]]
binding = "DB"
database_name = "zephyr"
database_id = "<from `wrangler d1 create zephyr`>"

[vars]
ENVIRONMENT = "production"
SCANNER_VERSION = "0.1.0"

# Logpush / analytics
[observability]
enabled = true
```

## KV schema (`SCANS` namespace)

| Key pattern                | Value                          | TTL    | Purpose                        |
|----------------------------|--------------------------------|--------|--------------------------------|
| `scan:<id>`                | gzipped JSON `ScanResponse`    | 7 days | Shareable scan result by id    |
| `cache:<sha256(url)>`      | gzipped JSON `ScanResponse`    | 1 hour | Re-scan deduplication          |
| `rl:ip:<ip>:<hour-bucket>` | integer count                  | 1 hour | Rate limit per IP              |
| `rl:url:<sha256(url)>`     | timestamp                      | 5 min  | Rate limit per target          |
| `cron:alert-baseline:<domain>` | JSON `{ revision, scored }`: the `SCORING_REVISION` and the scored check ids the alert history was computed over | none | Compare scores only over the same checks; re-baseline quietly when they differ |

**id format:** `nanoid(12)`. The API reads a scan by ID at `/scan/<id>`.
Public result, badge and share image URLs use the store domain.

## R2 layout (`zephyr-reports` bucket)

```
reports/<yyyy>/<mm>/<dd>/<id>.json     # full report archive
og/shoreline-1/<id>.png                 # store share PNG, by design version and scan
```

The API renders store PNGs on a cache miss. It no longer reads the earlier
`og/<id>.png` objects. Neither prefix has an object expiry set by the app.
Badges, SVG share images and leaderboard share images are not stored in R2.

## D1 schema

`apps/api/migrations/0001_init.sql`:

```sql
CREATE TABLE scans (
  id          TEXT PRIMARY KEY,
  domain      TEXT NOT NULL,
  target_url  TEXT NOT NULL,
  overall     INTEGER NOT NULL,
  grade       TEXT NOT NULL,
  category_commerce      INTEGER NOT NULL DEFAULT 0,
  category_product_data  INTEGER NOT NULL DEFAULT 0,
  category_checkout      INTEGER NOT NULL DEFAULT 0,
  category_discoverability INTEGER NOT NULL DEFAULT 0,
  category_content       INTEGER NOT NULL DEFAULT 0,
  scanned_at  TEXT NOT NULL,
  hidden      INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX idx_scans_domain ON scans(domain);
CREATE INDEX idx_scans_overall ON scans(overall DESC) WHERE hidden = 0;
CREATE INDEX idx_scans_scanned_at ON scans(scanned_at DESC);
```

**Leaderboard query** (top 100 by score, latest scan per domain):

```sql
SELECT s.* FROM scans s
JOIN (
  SELECT domain, MAX(scanned_at) AS latest
  FROM scans WHERE hidden = 0
  GROUP BY domain
) latest ON latest.domain = s.domain AND latest.latest = s.scanned_at
ORDER BY s.overall DESC, s.scanned_at DESC
LIMIT 100;
```

## Environment variables / secrets

### `apps/api` (Workers)

Phase 1 (v0.x → v0.3): **no secrets required.** Public-data scanning only.

Phase 4 (v0.4 — live AEO probes, parked for now):
```bash
wrangler secret put OPENAI_API_KEY
wrangler secret put ANTHROPIC_API_KEY
wrangler secret put PERPLEXITY_API_KEY
```

### `apps/web` (Pages)

`PUBLIC_API_BASE` — `https://api.isyourstoreagentready.com` (prod) / `http://localhost:8787` (dev). Set
via Pages dashboard or `.env` for local.

## How it deploys

A merge to `main` deploys both apps. GitHub Actions (`ci.yml`) only tests and builds.

- **API Worker** (`apps/api`, Worker `zephyr-scanner-api`): Cloudflare Workers Builds is connected to the repository. Its "Deploy default branch" trigger runs `npx wrangler deploy` on `main` (root directory `apps/api`, build command `cd ../.. && pnpm install --frozen-lockfile`). Its "Deploy non-production branches" trigger runs `npx wrangler versions upload` on every other branch: it uploads a version without deploying it, and shows on pull requests as the "Workers Builds: zephyr-scanner-api" check.
- **Web** (`apps/web`): Cloudflare Pages deploys `main` to production and builds a preview for every other branch. Previews call the production API, so a scan started on a preview is a real scan, stored in production.

The two deploys finish separately, so each side must keep working with the other's previous version: the API keeps the routes the live site uses, and the site copes with an API that doesn't have a new route yet.

The daily cron (`0 2 * * *`) rescans every leaderboard domain in one invocation, about 20 store requests per domain. That needs the Workers Paid plan's limit of 10,000 subrequests per invocation; the free plan allows 50.

## Local development

```bash
# install
pnpm install

# API (Hono Worker via wrangler dev)
pnpm dev:api    # → http://localhost:8787

# Web (Astro)
pnpm dev:web    # → http://localhost:4321

# Both, in parallel (recommended)
pnpm dev        # uses concurrently / pnpm parallel
```

`pnpm dev:api` uses `wrangler dev` which provides local KV / R2 / D1
emulation. No real Cloudflare account hits during development.

## Rate limiting

Implemented in `apps/api/src/rate-limit.ts` for `GET /scan` when it would run a new scan (cache hits are free):

- **Per IP:** 10 scans an hour (`rl:ip:<ip>:<hour-bucket>`), keyed on `CF-Connecting-IP`. The website calls `/scan` from the visitor's browser, so each visitor has their own quota. A request from a Worker or Pages Function to another zone carries Cloudflare's shared Workers address in `CF-Connecting-IP` ([Cloudflare docs](https://developers.cloudflare.com/fundamentals/reference/http-headers/#cf-connecting-ip-in-worker-subrequests)), so a server-side caller would share one quota with every visitor.
- **Per store:** 1 scan every 5 minutes (`rl:url:<sha256(url)>`).
- **Bypass:** the daily cron and the seed script send `X-Agent-Ready-Internal: <INTERNAL_SECRET>`.

When throttled:
```http
HTTP/1.1 429 Too Many Requests
Retry-After: 3247
Content-Type: application/json

{"error":"rate limit exceeded","retryAfter":3247}
```

The per-store limit answers `{"error":"scan rate-limited for this URL","retryAfter":240}`. Browsers can't read `Retry-After` cross-origin, so the website reads `retryAfter` from the body.

## Observability

- **Workers Logs:** enabled via `[observability]` in `wrangler.toml`. Tail
  with `wrangler tail`.
- **Workers Analytics:** built-in metrics (requests, errors, CPU time, latency).
- **Cloudflare Web Analytics:** drop the snippet on the Astro landing for
  privacy-friendly page views.
- **Sentry** (recommended, v0.2+): one project for API, one for Web. Free tier
  is plenty until launch. Skip for v0.1 to keep dependency surface small.

## Custom UA + scanner identity

The scanner identifies itself on every outbound `fetch`:

```
User-Agent: AgentReadyBot/<API_VERSION> (+https://isyourstoreagentready.com)
```

`USER_AGENT` in `apps/api/src/env.ts` sets it (`API_VERSION` is `0.3.0`). Scans send
GET requests only. The About page (`isyourstoreagentready.com/about`) and `/methodology`
document this.

## Pre-launch checklist

- [ ] DNS for `isyourstoreagentready.com` delegated to Cloudflare
- [ ] Cloudflare Pages project `zephyr-scanner` created
- [ ] Workers project `zephyr-scanner-api` created
- [ ] KV namespace `SCANS` created (prod + preview)
- [ ] R2 bucket `zephyr-reports` created
- [ ] D1 database `zephyr` created + migrations applied
- [ ] GitHub Actions secrets set (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`)
- [ ] Custom domains pointed (`isyourstoreagentready.com`, `api.isyourstoreagentready.com`); the old `zephyr.build` hosts stay attached for redirects and embedded badges
- [ ] First manual `wrangler deploy` completed (to confirm custom-domain binding)
- [ ] `/scan` returns 200 against a known-good Weaverse demo store
- [ ] Disclaimer banner live on result page
