# Web App Spec — `apps/web`

**Stack:** Astro + Tailwind CSS + minimal React islands.
**Deploy:** Cloudflare Pages, `output: "server"` (every page renders in the Pages Function).
**Domain:** `isyourstoreagentready.com`. `src/middleware.ts` sends `zephyr.build`, `www.zephyr.build` and `www.isyourstoreagentready.com` to it with a 301. Every page has a canonical link to `https://isyourstoreagentready.com{path}`; unknown paths render `src/pages/404.astro` with status 404. `public/llms.txt` describes the site for agents.

---

## Pages

### `/` — Landing

**Sections, top to bottom:**

1. **Nav bar** — left: Agent Ready logo and wordmark. Right: Hydrogen, Leaderboard, Methodology, GitHub, "Powered by Weaverse". Below 1024 px the links are one row of pills under the logo that scrolls sideways by itself, with no scrollbar: a fade marks the side with more links, and the current page's link is scrolled into view on load. The page itself never scrolls sideways.
2. **Hero**
   - Headline: **Shopify built the rails.**
   - Sub-headline: **Agent Ready tells you if your store is on them.**
   - Scan input (large, centered): `[ https://yourstore.com ]  [ Scan now → ]`
   - The field starts empty. Focus it to see up to eight recently submitted hostnames from this browser, newest first. Typing filters the list. Each site has separate scan and remove buttons. Escape closes the list and returns focus to the field.
   - Subtext: "Free. No signup. Built by [Weaverse](https://weaverse.io)."
3. **"What we check"** — 5 category cards in a row (Discoverability, Content, Commerce, Product Data, Checkout). Each card lists 2-3 checks + a tooltip.
4. **Leaderboard link** in the navigation. The home page does not fetch ranked rows.
5. **How it works** — 3 steps with icons:
   - Paste your URL
   - We run 15 checks across 5 commerce-readiness categories
   - Get a score + fix-it action list
6. **For developers** — short pitch for embedding the badge + open-source link
7. **Footer** — The shared footer keeps the MIT and Weaverse credit. Its navigation links to How Agent Ready compares, both individual comparisons (Shopify Commerce Readiness and Cloudflare Agent Readiness), About Agent Ready and the GitHub repository.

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
2. **Big score** — the overall number in the display serif, its grade chip (for example "A · Excellent") and a tide meter: the five grade bands (F to A) with a marker at the score, `role="img"` named "{score} out of 100". Category bars sit beside it.
3. **Limited-coverage banner** (conditional, when `meta.limitedCoverage === true`):
   > ⚠️ Scanner is in early development. This score reflects {checksCovered} of {checksTotal} planned checks. Full coverage coming soon.
4. **Category breakdown** — 5 horizontal bars with sub-scores
5. **Check list** — grouped by category, every category open. A check with a fix hint opens with the page; passing checks stay one line. Raw evidence stays closed unless the check failed. Each row's words are plain text and its chevron is the disclosure button (`aria-expanded`), opened with UI SDK's `bindPanel` (`src/lib/disclosure.ts`); closed panels are `hidden="until-found"`, so find in page opens them, and every check's text stays in the HTML and the Markdown version. Without JavaScript every panel shows open.
   When a scored check fails, **Get a fix prompt** appears beside the Fix first link. It opens a dialog with one plain-text prompt, built from the stored report in check-list order with the methodology and sources for that scan. It makes no request. If copying is blocked, the prompt is selected for a manual copy.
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
- Rank, Domain (linked to `/scan/{domain}`), Score, Grade, Scanned at. Below 640 px the Scanned column is hidden with CSS; it stays in the HTML and the Markdown version.
- Category: a native `<select>` in a UI SDK Field (All / Commerce / Product Data / Checkout / Discoverability / Content)
- Period: a UI SDK Segmented Control (Last 7 days / Last 30 days / All time)
- A change applies at once: the filter fetches the server-rendered page for the new filter, swaps in `#leaderboard-results` and updates the address, so focus stays where it was (no page load). Without JavaScript a plain form with Apply does the same.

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

Pages render on the server. Islands, built with UI SDK (`@ui-sdk/react` and `@ui-sdk/core`, 0.1.0-beta.24), exist only where there is behavior:

| Component | Page | UI SDK parts | Hydration |
|---|---|---|---|
| `<ScanButton />` | `/scan/[domain]` | Button, Progress (indeterminate) | `client:load` |
| `<LeaderboardFilter />` | `/leaderboard` | Field with a native `<select>` (FieldControl), Segmented Control | `client:idle` |
| `<SubscribeForm />` | `/scan/[domain]` | Field, Input, Button, FieldError | `client:visible` |
| `<ShareButtons />` | `/scan/[domain]` | Toolbar (one tab stop, arrow keys), Collapsible for the embed code | `client:visible` |

The home scan form uses native inputs and buttons with a small script instead of loading React. Its recent sites stay in `localStorage`; only the chosen hostname enters the existing scan flow. The check rows on the result page aren't an island either: their markup is server-rendered and a small script binds them with `@ui-sdk/core`'s `bindPanel`. Island content is left out of the Markdown version (`src/lib/agent.ts`), so readable content stays outside islands.

UI SDK's `layer.css` is imported first in `src/styles/global.css`, so every site style wins over it.

---

## Design tokens (Shoreline)

The palette is PANTONE 14-4812 Aqua Splash, the Color of the Year 2027, and colors sampled from its 2027 palettes. `src/styles/tokens.css` holds every token as a CSS custom property; `tailwind.config.mjs` maps them to class names and replaces Tailwind's palette, so only these names exist:

- Surfaces: `page` (Seed Pearl tint), `surface`, `surface-sunken`, `aqua` (Aqua Splash, the header and home hero), `aqua-tint` (inner page and result headers).
- Text and lines: `ink`, `ink-muted`, `line` (decorative), `line-strong` (input borders, 3:1).
- Actions: `primary` (Galaxy Blue), `primary-hover`, `link`, `focus`; `deep` for the Galaxy Blue bands.
- Grades A to F: `grade-{a..f}` fills for bars and the meter, `-tint` behind chips, `-ink` for text (Sea of Belize, Niagara, Amber Green, Spice Route, Tibetan Red); `unknown` for "Couldn't check", "Not found" and "Not checked".

Every text pair meets WCAG AA (4.5:1, 3:1 for large text). Focus is a 2 px Galaxy Blue ring 3 px off the element (Aqua Splash on the Galaxy Blue bands). `prefers-reduced-motion` turns transitions and animations off.

Fonts: the Weaverse type, as on weaverse.io. Space Grotesk 700 for headings, the wordmark and grade letters; Geist for body and UI (400 to 700); Geist Mono for scores, ranks, dates, evidence and code. All three are under the SIL Open Font License 1.1 (`OFL.txt` next to each family's files in `public/fonts`) and self-hosted as Latin WOFF2 subsets that also carry the characters the pages use (`·`, `…`, `→`, quotes and dashes): Space Grotesk 11.5 KB (static 700), Geist 18.0 KB and Geist Mono 14.0 KB (variable, 400 to 700). A page loads only the faces its text uses, 44.4 KB at most, and preloads only the face of its LCP element (the layout's `lcpFont`): Space Grotesk on the home page, the leaderboard, an unscanned store's page and 404; Geist Mono, the score numeral's face, on result pages; Geist on text pages. Every face has `font-display: swap` and a fallback face (Arial, Arial Bold or Courier New with `size-adjust` and ascent and descent overrides from the web font), so the swap doesn't shift the layout.

- Roles are tokens in `src/styles/tokens.css`: `--font-display` (with `--font-display-weight`), `--font-body`, `--font-mono` and `--font-num`; Tailwind's `font-display`, `font-sans`, `font-mono` and `font-num` read them. `font-num` also sets tabular figures, so scores, ranks and dates line up.
- To change the type, replace the files in `public/fonts`, their `@font-face` and fallback rules in `src/styles/fonts.css`, the tokens, and the file map in `src/lib/fonts.ts`.

Logo: `/logo.svg` next to the wordmark `Agent Ready` in Space Grotesk.

---

## SEO

- Every page has its own `<title>` (60 characters or fewer) and meta description (160 or fewer). Result pages for long domains fall back to shorter wording (`src/lib/site.ts`).
- Share image on every page: the store's `/og/{domain}.png` from the API on result pages, the leaderboard's on `/leaderboard`, otherwise `public/og.png` (1200 by 630). Its source is `scripts/og-image.svg` in the Shoreline colors and the site's type: its words are outlined paths, shaped with HarfBuzz from the files in `public/fonts`, so any SVG renderer (resvg, for one) gives the same PNG without fonts installed. Each text group keeps its words in `aria-label`. Every line of text meets WCAG AA on the pixels under it.
- JSON-LD (`src/lib/structured-data.ts`): Organization (Weaverse), WebSite and WebApplication on `/`; BreadcrumbList on inner pages; a WebPage about the store's website, dated by its latest scan, on result pages with a stored scan. No rating or review markup.
- `sitemap.xml` is rendered on request. It lists the site's pages plus up to 100 result pages from `/leaderboard?period=all&limit=100`, with `<lastmod>` from each store's latest complete scan since scoring v2 began. If the API is down, only the site's pages are listed.
- Canonical URL for `/scan/{domain}` strips query params except `?fresh`

---

## For agents

- **Link header** on every HTML page (`src/middleware.ts`, `src/lib/agent.ts`): the API catalog (`api-catalog`), the OpenAPI description (`service-desc`), the API docs (`service-doc`), and the sitemap and `llms.txt` (`describedby`; IANA has no `sitemap` or `llms` relation).
- **Markdown for agents:** a page requested with `Accept: text/markdown` (preferred over `text/html`) comes back as Markdown of its `<main>` content, with the title, description and canonical URL as front matter, `Content-Type: text/markdown; charset=utf-8` and `Vary: Accept`. The shared header and footer are outside `<main>` and are not repeated in Markdown. Browsers get HTML.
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

Client JavaScript per page, gzip: the page's scripts and its islands with everything they import, whether loaded with the page or later. The budgets are the React 19 and UI SDK sizes of Dec 2026 with about 10% headroom.

| Page | Dec 2026 | Budget |
|---|---|---|
| Landing (`/`) | 4.7 KiB | 109 KiB |
| Result page (`/scan/{domain}`) | 113.0 KiB | 124 KiB |
| Result page with no scan yet | 93.5 KiB | 103 KiB |
| Leaderboard | 103.1 KiB | 113 KiB |
| Methodology, Hydrogen, About, Compare, 404 | 3.1 KiB | 3.4 KiB |

These figures exclude inline scripts. Every page's HTML also carries the header's inline nav script (0.6 KiB gzip). On the landing page, the nav and the inline example together add 1.6 KiB gzip.

Fonts: about 100 KB of WOFF2 or less per page, with only the LCP element's face preloaded. Today a page loads 44.4 KB at most (see Design tokens).

- LCP, TBT and CLS must not regress against the previous release (lab: mobile emulation, 4x CPU slowdown, Slow 4G).
- Result page: SSR-rendered, <1s TTFB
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
