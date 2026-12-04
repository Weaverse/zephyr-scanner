# AGENTS.md

Agent Ready (isyourstoreagentready.com) scores how ready an online store is for AI shopping agents. pnpm workspace (`pnpm@9.0.0`, Node 24): `packages/checks` (the checks), `packages/scoring`, `packages/badge`, `packages/discovery` (agent-facing documents and the MCP tool contract), `apps/api` (Hono on Cloudflare Workers), `apps/web` (Astro on Cloudflare Pages).

## Gates

Before a PR: `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm lint`, `pnpm -r test`, `pnpm -r build`. CI runs install, test and build.

## Check contract

Each check in `packages/checks/src` is a `Check` listed in `allChecks` (`src/index.ts`).

- `run(ctx)` is a pure async function. Every request goes through `ctx.fetch`. `runAll` wraps it in the per-scan fetch (one request per URL, 4 in flight for visitors or 1 for nightly rescans, 8 s timeout; a 429 pauses the whole scan for its capped Retry-After, then the URL is retried once), so read shared pages through the helpers in `src/util`: `fetchText`, `fetchHome`, `loadUcp`, `samplePdp`, `sampleVariant`.
- Return a 0 to 100 `score` (passes at 60), a plain-English `detail`, `evidence` for the result page, and a `fixHint` on every failure.
- When the scanner can't evaluate the check (429, a 401/403 without a JSON body, a bot challenge page, a timeout, nothing to test with), return `blockedResult` or `unscoredResult`. The check then reads "Couldn't check" and is left out of the score.
- Severity sets the weight: critical 3, important 2, nice-to-have 1, `info` 0 (emerging protocols, shown but never scored).
- Tests use vitest with fixtures in `test/fixtures/<check-id>/` and `test/helpers/mock-fetch.ts`, offline. Build fixtures from real responses.
- A new or changed check updates `docs/CHECKS.md`, `docs/scoring.md` and the website's `/methodology` page with its primary source, and bumps `METHODOLOGY_VERSION` when scores change meaning.

## Protocol claims

Base every check on a published source: a spec, platform documentation or a live response. When a source is unclear, ship the item as `info` and say so in its detail. User-facing text (check names, details, fix hints, pages) is plain English without em dashes.

## Live traffic and deploys

- Smoke scans of real stores use public GET requests only, one at a time, with the scanner's user agent.
- Wrangler and the Cloudflare API reach production; run them only when a maintainer asks.
- A merge to `main` deploys both apps: Workers Builds deploys the API Worker and Pages deploys the web app (`docs/deployment.md`). The two finish separately, so keep each working with the other's previous version. Pages previews call the production API: a scan started on a preview is real.
- Visitor scans run from the browser (`apps/web/src/lib/scan-client.ts`) so the API limits each visitor by their own IP. Don't call `/scan` from the Pages Function: the API would see Cloudflare's shared Workers address, and every visitor would share one quota.
- D1 schema changes are additive files in `apps/api/migrations`, applied by a maintainer.
- The website serves the agent discovery documents (`/.well-known/*`, `/openapi.json`) from `packages/discovery`; the API's MCP server (`apps/api/src/mcp.ts`) reads the same tool definitions and scan limits. A change to an API route updates `docs/api.md` and the OpenAPI description together (`apps/api/test/openapi.test.ts`). MCP tools that scan go through `requestScan` (`apps/api/src/scan-request.ts`), which keeps `/scan`'s cache and limits.

## Docs

`docs/api.md` (API contract), `docs/scoring.md` (formula), `docs/CHECKS.md` (check matrix), `docs/web.md` (site), `docs/deployment.md` (Cloudflare resources). `docs/plan/` and `docs/specs/` are the May 2026 build notes, kept for history.
