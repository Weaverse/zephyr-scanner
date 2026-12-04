# isyourstoreagentready

> **Is your store agent-ready?** A commerce-focused agent readiness scanner.
> Built by [Weaverse](https://weaverse.io).

Inspired by [isitagentready.com](https://isitagentready.com) — narrowed and sharpened for Shopify, Hydrogen, and the agentic commerce era.

## What it checks

12 scored checks across 5 categories (methodology v2.1, Dec 2026), plus emerging protocols shown without a score:

- **Commerce**: UCP profile (2026-08-25), headless storefront wiring (profile, `rel="ucp"` and `/buy` permalink on your own domain), Shopify Catalog eligibility, WebMCP tools
- **Product data**: Product JSON-LD (including `ProductGroup.hasVariant`), variants and pricing, Open Graph
- **Checkout**: cart permalink that hands off to checkout with a real variant
- **Discoverability**: robots.txt access for AI search and user-triggered agents, sitemap
- **Content**: agents.md or llms.txt, Markdown for agents
- **Emerging, not scored**: MCP server card, ACP, x402/MPP, ARD manifest, Agent Skills index, AP2, hreflang

See [`docs/CHECKS.md`](./docs/CHECKS.md) for the matrix and https://isyourstoreagentready.com/methodology for sources.

## Quick start

```bash
pnpm install
pnpm dev:api   # API on http://localhost:8787
pnpm dev:web   # Landing on http://localhost:4321
```

Scan a store:

```bash
curl "http://localhost:8787/scan?url=https://scoutshop.com"
```

## Project structure

```
isyourstoreagentready/
├── apps/
│   ├── api/          # Hono on Cloudflare Workers — scan engine
│   └── web/          # Astro static site — landing + scan results
├── packages/
│   ├── checks/       # Individual check modules (pure TS)
│   ├── scoring/      # Weighted scoring rubric
│   ├── badge/        # SVG badge generator
│   └── discovery/    # Agent-facing documents: MCP tools, server card, OpenAPI, catalogs, skill
└── docs/specs/       # UCP, ACP, MPP, x402, WebMCP spec briefs
```

## Tech stack

- **Hono** on **Cloudflare Workers** — geo-distributed scan engine
- **Astro** — landing + result pages, React islands where needed
- **TypeScript** end-to-end, **pnpm** workspace

## Status

Methodology v2.1 (Dec 2026). The leaderboard ranks complete scans from v2 onward and refreshes in small nightly batches. Older results and badges remain available. Scans are cached in KV and archived in R2. CI runs tests and builds. Working agreement for coding agents: [`AGENTS.md`](./AGENTS.md).

## License

MIT
