# Web App Spec — `apps/web`

**Stack:** Astro + Tailwind CSS + minimal React islands.
**Deploy:** Cloudflare Pages, `output: "server"` (every page renders in the Pages Function).
**Domain:** `isyourstoreagentready.com`. `src/middleware.ts` sends `zephyr.build`, `www.zephyr.build` and `www.isyourstoreagentready.com` to it with a 301. Every page has a canonical link to `https://isyourstoreagentready.com{path}`; unknown paths render `src/pages/404.astro` with status 404. `public/llms.txt` describes the site for agents.

---

## Pages

### `/` — Landing

**Sections, top to bottom:**

1. **Nav bar** — left: Agent Ready logo and wordmark. Right: Hydrogen, Compare, Leaderboard, Methodology, About, GitHub, "Powered by Weaverse". On phones the links wrap onto the next lines under the logo, so no page scrolls sideways at 390 px.
2. **Hero**
   - Headline: **Shopify built the rails.**
   - Sub-headline: **Agent Ready tells you if your store is on them.**
   - Scan input (large, centered): `[ https://yourstore.com ]  [ Scan now → ]`
   - Subtext: "Free. No signup. Built by [Weaverse](https://weaverse.io)."
3. **"What we check"** — 5 category cards in a row (Discoverability, Content, Commerce, Product Data, Checkout). Each card lists 2-3 checks + a tooltip.
4. **Leaderboard link** in the navigation. The home page does not fetch ranked rows.
5. **How it works** — 3 steps with icons:
   - Paste your URL
   - We run 15 checks across 5 commerce-readiness categories
   - Get a score + fix-it action list
6. **For developers** — short pitch for embedding the badge + open-source link
7. **Footer** — links, MIT, GitHub, Weaverse

### `/scan/[domain]` — Result page

`GET` renders the latest stored scan from `GET /scan/latest/{domain}` and never runs a scan, so crawlers can't trigger scans. A domain that isn't a plausible hostname returns 404; a valid domain with no stored scan shows "hasn't been scanned yet" with a Scan now button (`noindex`).

Scans run in the visitor's browser (`src/components/ScanButton.tsx`, `src/lib/scan-client.ts`), so the API's per-IP limit applies to each visitor. The page itself never calls `/scan`: from the Pages Function the API would see Cloudflare's shared Workers address, and every visitor would share one quota.

- **Scan now** calls `GET {PUBLIC_API_BASE}/scan?url={domain}` (reuses a scan from the last hour). **Re-scan** adds `fresh=true`.
- While the scan runs, the button shows a spinner and a line under it counts the seconds. When the scan is stored, the page loads again and shows it.
- A 429 shows the wait (`retryAfter`) and says whether the store was scanned in the last 5 minutes or the visitor has run too many scans this hour. Any other failure asks the visitor to try again.
- The homepage form sets a `sessionStorage` flag before it opens the result page. If the store has no stored scan, the page starts the scan on load. A plain visit (a shared link, a crawler) never starts one.
- With JavaScript off, the page says that scanning needs JavaScript.

**Sections:**

1. **Result header** — big domain name, scan timestamp, "Re-scan" button (runs the scan in the browser)
2. **Big score** — large circular gauge, overall number + grade letter. Color: green (A/B), yellow (C), red (D/F).
3. **Limited-coverage banner** (conditional, when `meta.limitedCoverage === true`):
   > ⚠️ Scanner is in early development. This score reflects {checksCovered} of {checksTotal} planned checks. Full coverage coming soon.
4. **Category breakdown** — 5 horizontal bars with sub-scores
5. **Check list** — grouped by category. Passed checks collapsed by default. Failed checks expanded showing `detail` + `fixHint` + `evidence` (the evidence as a small `<details><summary>Raw data</summary>` block).
6. **Share row**
   - Twitter share button (pre-filled tweet)
   - Copy link button
   - Embed badge code (copy button; the code is only rendered after a click, so crawlers never read its URLs)
7. **CTA card** — "Built on Hydrogen? Get these issues fixed automatically with [Weaverse →]"

Information-only checks (severity `info`) are listed in an "Emerging protocols" panel under the check list, with notes for x402/MPP and signed agents. The header links the scan's methodology: "Methodology v2.1, Dec 2026" (or "Methodology v2, Dec 2026" for scans stored under v2), or a re-scan prompt for scans stored before v2.

### `/methodology`

Static. Every scored check with what it checks, why it matters and its primary sources, the emerging protocols and why they aren't scored, how the scanner visits a store, and a changelog. Update it with every check change.

### `/leaderboard`

Fetches `GET /leaderboard` for up to 50 stores. Every filter ranks only complete scans from scoring v2 onward:
- Rank, Domain (linked to `/scan/{domain}`), Score, Grade, Scanned at
- Filter dropdown: All / Discoverability / Commerce / etc.
- Period dropdown: 7d / 30d / all

### `/about`

Static. Explains:
- What's a check (link to `CHECKS.md`)
- Who built it (Weaverse)
- Protocols covered (UCP, ACP, MPP, x402, WebMCP, MCP)
- How to contribute (link to `CONTRIBUTING.md`)
- License (MIT)

### `/docs` (optional v1.1)

Redirect to GitHub docs folder.

---

## React Islands

Astro is static by default. Add `client:load` only where needed:

| Component | Page | Why |
|---|---|---|
| `<ScanInput />` | `/` | Live URL validation + form submit |
| `<ShareButtons />` | `/scan/[domain]` | Clipboard API, dropdown state |
| `<LeaderboardFilter />` | `/leaderboard` | Filter state |
| `<CategoryGauge />` | `/scan/[domain]` | Animated counter (optional) |

Everything else is pure server-rendered HTML.

---

## Design tokens (Tailwind config)

```ts
colors: {
  ink: {           // neutral slate scale: text, borders, surfaces
    50:  "#f8fafc",
    100: "#eef2f6",
    200: "#dde3ea",
    500: "#64748b",
    600: "#475569",
    700: "#334155",
    900: "#0f172a"
  },
  grade: {
    a: "#10b981", // emerald
    b: "#22c55e", // green
    c: "#eab308", // yellow
    d: "#f97316", // orange
    f: "#ef4444"  // red
  }
}
fontFamily: {
  display: ["Inter", "sans-serif"],
  mono:    ["JetBrains Mono", "monospace"]
}
```

Logo: `/logo.svg` next to the wordmark `Agent Ready` in the mono font.

---

## SEO

- Every page has its own `<title>` (60 characters or fewer) and meta description (160 or fewer). Result pages for long domains fall back to shorter wording (`src/lib/site.ts`).
- Share image on every page: the store's `/og/{domain}.png` from the API on result pages, the leaderboard's on `/leaderboard`, otherwise `public/og.png` (1200 by 630). Its source is `scripts/og-image.svg`, rendered with resvg and the Roboto fonts in `apps/api/src/fonts`.
- JSON-LD (`src/lib/structured-data.ts`): Organization (Weaverse), WebSite and WebApplication on `/`; BreadcrumbList on inner pages; a WebPage about the store's website, dated by its latest scan, on result pages with a stored scan. No rating or review markup.
- `sitemap.xml` is rendered on request. It lists the site's pages plus up to 100 result pages from `/leaderboard?period=all&limit=100`, with `<lastmod>` from each store's latest complete scan since scoring v2 began. If the API is down, only the site's pages are listed.
- Canonical URL for `/scan/{domain}` strips query params except `?fresh`

---

## For agents

- **Link header** on every HTML page (`src/middleware.ts`, `src/lib/agent.ts`): the API catalog (`api-catalog`), the OpenAPI description (`service-desc`), the API docs (`service-doc`), and the sitemap and `llms.txt` (`describedby`; IANA has no `sitemap` or `llms` relation).
- **Markdown for agents:** a page requested with `Accept: text/markdown` (preferred over `text/html`) comes back as Markdown of its `<main>` content, with the title, description and canonical URL as front matter, `Content-Type: text/markdown; charset=utf-8` and `Vary: Accept`. Browsers get HTML.
- **Discovery documents**, built in `packages/discovery` and served with open CORS and an hour of caching:
  - `/.well-known/api-catalog`: RFC 9727 linkset (`application/linkset+json`) for the HTTP API and the MCP server;
  - `/openapi.json`: OpenAPI 3.1 description of the API (`docs/api.md` is the contract);
  - `/.well-known/mcp/server-card.json`: the MCP server card (SEP-2127) for `https://api.isyourstoreagentready.com/mcp`;
  - `/.well-known/agent-skills/index.json` and `/.well-known/agent-skills/check-store-agent-readiness/SKILL.md`: Agent Skills Discovery v0.2.0;
  - `/.well-known/ard.json`: the ARD manifest (Agentic Resource Discovery v0.91) listing all of the above, linked from each page's `<head>` with `rel="ard"`. The same document is at the predecessor path `/.well-known/ai-catalog.json` (`rel="ai-catalog"`), which isitagentready.com reads.
- **WebMCP** (`src/lib/webmcp.ts`): when the browser has `document.modelContext` (or the older `navigator.modelContext`), each page registers `scan_store`, which scans from the visitor's browser like the Scan button, within the visitor's limits, and `open_store_result`.
- **Badge:** `/badge/{domain}.svg` on this domain serves the API's badge (edge-cached for an hour), so badge snippets copied before Dec 2026 work. New snippets use the API's URL.

---

## Analytics

- Cloudflare Web Analytics (privacy-first, no cookies)
- Track: `/`, `/scan/*` (with domain as event prop), `/leaderboard`, scan submissions

---

## Performance budget

- Landing: <50KB JS, <500ms TTI on 4G
- Result page: <100KB JS, SSR-rendered, <1s TTFB
- Lighthouse: 95+ on Performance/Accessibility/SEO/Best Practices

---

## Share copy templates

**Twitter share (default tweet):**
```
My Shopify store scored {score}/100 on Agent Ready, the agent-readiness scanner for commerce.

Check yours: https://isyourstoreagentready.com/scan/{domain}
```

**Badge embed:**
```html
<a href="https://isyourstoreagentready.com/scan/{domain}">
  <img src="https://api.isyourstoreagentready.com/badge/{domain}.svg" alt="Agent readiness: {grade} {score}" />
</a>
```
