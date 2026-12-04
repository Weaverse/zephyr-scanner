# Check Matrix

Methodology **v2, Dec 2026** (`METHODOLOGY_VERSION` in `packages/checks/src/index.ts`, stamped on every scan as `meta.methodology`). The website's `/methodology` page lists the same checks with the source each one is based on.

## Scored checks

| id | Check | Category | Severity (weight) |
|---|---|---|---|
| `ucp-profile` | UCP profile (2026-08-25) | commerce | critical (3) |
| `headless-wiring` | Headless storefront wiring | commerce | critical (3) |
| `product-jsonld` | schema.org Product JSON-LD on PDP | product-data | critical (3) |
| `product-variants` | Variant, pricing and availability clarity | product-data | important (2) |
| `cart-permalink` | Cart permalink hands off to checkout | checkout | important (2) |
| `robots-txt` | robots.txt allows AI agents | discoverability | important (2) |
| `catalog-eligibility` | Shopify Catalog eligibility | commerce | important (2) |
| `sitemap-xml` | sitemap.xml present and valid | discoverability | important (2) |
| `agents-md` | agents.md or llms.txt for agents | content | nice-to-have (1) |
| `webmcp` | WebMCP tools for browser agents | commerce | nice-to-have (1) |
| `markdown-nego` | Markdown for agents (homepage and product page) | content | nice-to-have (1) |
| `og-twitter` | Open Graph + Twitter card on PDP | product-data | nice-to-have (1) |

## Emerging protocols (severity `info`, never scored)

| id | Check | What it looks at |
|---|---|---|
| `mcp-card` | MCP server card | `{endpoint}/server-card` for the MCP endpoint in the UCP profile (SEP-2127) |
| `acp` | Agentic Commerce Protocol | `/.well-known/acp.json` |
| `ard-manifest` | ARD manifest | `/.well-known/ard.json` |
| `agent-skills` | Agent Skills index | `/.well-known/agent-skills/index.json`, and whether agents.md links a SKILL.md |
| `ap2` | AP2 mandates through UCP | capabilities in the UCP profile naming ap2 |
| `hreflang` | Hreflang / locale signals | homepage `<link rel="alternate" hreflang>` |

x402/MPP and signed agents (Web Bot Auth) have nothing to check on a store's domain; the result page explains them without a check.

Removed in v2: `checkout-handoff` (folded into `cart-permalink`: an empty-cart `GET /checkout` is not an agent path) and `x402-headers`. Renamed: `llms-txt` → `agents-md`, `webmcp-or-trusted-agent` → `webmcp`, `acp-markers` → `acp`.

## How checks read responses

- **One request per URL per scan.** `runAll` shares a per-scan fetch between checks and times out each request after 8 s. Visitors can have 4 requests in flight; a nightly rescan sends one at a time with a 250 ms pause before each request. A 429 pauses the whole scan for its `Retry-After` (capped at 3 s, at most 6 s of pauses per scan) and the URL is retried once. Homepage, UCP profile, sitemap and product page are each fetched once and read by every check that needs them.
- **Couldn't check is not a failure.** A 429, a 401/403 without a JSON body, a bot challenge page, a timeout, nothing to test with, or a crash marks the check `unscored` with the reason; it is left out of the score (see `docs/scoring.md`).
- **UCP profile** reads `/.well-known/ucp`: the 2026-08-25 shape (`ucp.version`, `ucp.services` and `ucp.payment_handlers` present, empty registries allowed) earns 40; then 15 each for a released version (2026-08-25, 2026-04-08, 2026-01-23, 2026-01-11), an `mcp` or `rest` service endpoint (any host), coverage of the 7 core capabilities (catalog search and lookup, cart, checkout, order, permalink, Ask; pro rata) and `rel="ucp"` on the homepage (Link header or `<link>` tag, Shopify's convention). A JSON body without the shape scores 10. The old flat third-party shape is no longer accepted.
- **Headless storefront wiring** checks the store's own domain: profile loads (50), `rel="ucp"` advertised (20), and the profile's permalink endpoint `{endpoint}/{variant_id}:1` redirects to a cart or checkout (30). When the permalink endpoint is on another host (the Shopify store behind a headless storefront), that store's homepage is checked first: a `/password` page fails the permalink part without needing a variant. A blocked or failed request on that homepage doesn't count as a password page: the `/buy` test decides. Parts that couldn't be tested are left out and the rest scaled. The fix depends on the detected stack: Shopify theme (`powered-by: Shopify`), Hydrogen on Oxygen (`powered-by` with Oxygen), Hydrogen, Next.js (`x-powered-by: Next.js` or `/_next/static/`), or other. `rel="ucp"` and the stack are read only from a homepage that loaded (2xx); otherwise the `rel="ucp"` part is left out, no stack is named, and the fix covers every stack.
- **Product data** takes the first product URL from the product sitemap, skipping gift cards. Offers are read from the Product and from each `hasVariant` Product of a ProductGroup. Product JSON-LD: node 45, +10 each for name, image, description, offers, +5 each for brand, a GTIN/MPN/SKU, and `hasMerchantReturnPolicy` or `shippingDetails`. A sitemap without product URLs is reported as such instead of judging another page.
- **Cart permalink** finds a real variant ID on the sampled product page (JSON-LD offer URLs, the add-to-cart form, variant IDs in the page data, then `/products/{handle}.js`). It requests the UCP permalink `{endpoint}/{variant_id}:1` first, then `/cart/{variant_id}:1`, without following redirects (redirects that keep the permalink path, such as a locale prefix, are followed). UCP permalink to a cart or checkout: 100. Only `/cart` works: 90 without an advertised endpoint or when the advertised endpoint couldn't be checked (429, bot challenge, timeout), 60 when the advertised endpoint answered and failed. When nothing hands off, the advertised endpoint decides (a headless store may serve only `/buy`): if it couldn't be checked, or the UCP profile itself couldn't be read (so the endpoint is unknown), the check is unscored; if it answered (a 4xx, a redirect elsewhere, a password page), the check fails. Without an advertised endpoint, `/cart` decides the same way. When the store behind the endpoint shows a password page, the fix says so. Redirect locations are stored without checkout tokens.
- **Request sharing.** URLs are normalised before the per-scan cache, so `https://shop.com` and `https://shop.com/` are one request.
- **robots.txt** is evaluated per RFC 9309 for 11 agents on `/` and `/products/`: search agents OAI-SearchBot, Claude-SearchBot, PerplexityBot, Amzn-SearchBot, Meta-WebIndexer; user-triggered agents ChatGPT-User, Claude-User, Perplexity-User, Google-Agent, Amzn-User, meta-externalfetcher. All allowed: 90, plus 10 for a `Sitemap:` line. Any blocked: at most 50 plus the Sitemap points. No robots.txt (4xx) or an HTML page: everyone allowed (90). 5xx: 0. Training crawlers (GPTBot, ClaudeBot, Google-Extended, Applebot-Extended, CCBot, meta-externalagent) and `Content-Signal` lines are reported, not scored.
- **Shopify Catalog eligibility** looks for `/policies/terms-of-service`, `/policies/privacy-policy` and `/policies/refund-policy` on the storefront, then on the Shopify store the UCP permalink endpoint points to, and checks both homepages for a `/password` redirect. A policy counts when the final response is the policy page: HTTP 200 at `/policies/{handle}` (a locale prefix such as `/en-us` is fine) that isn't a not-found page (a title or `<h1>` saying "404" or "not found", as Shopify's 404 page does). The policy's name isn't required there, because some Hydrogen themes title policy pages with the shop name only. A redirect from `/policies/{handle}` to the store's own legal page also counts (`redirected-named`, as headless storefronts such as Next.js builds do) when it stays on the same site (the same host, or `www.` added or removed), doesn't land on `/`, ends in a 200 that is neither a password page nor a not-found page, and the page's `<title>` or `<h1>` names the policy: "terms" for terms of service, "privacy", and "refund" or "return". Any other redirect (the homepage, another site, a page that doesn't name the policy, `/password`) doesn't count, and the lookup moves on to the Shopify store. Each origin's answer is in the evidence (`checked`). Each origin's password state comes from its homepage: a `/password` redirect is a password page, a 2xx or 4xx answer is no password, and a blocked request or a server error is unknown. All three and no password: 100; a password page: 0; a missing policy: 25 per policy found. Otherwise, an unknown password state, a blocked UCP profile (the Shopify store behind the storefront is then unknown) or a policy request that was blocked leaves the check unscored. The detail never says "No storefront password" for a homepage it didn't see, and lists policies it couldn't check apart from missing ones.
- **agents.md or llms.txt** reads `/agents.md`, then `/llms.txt`. Must be `text/markdown` or `text/plain` and not an HTML page: 60, +15 for linking `/.well-known/ucp`, +15 for policies, +10 for `sitemap.xml`.
- **WebMCP** passes on Shopify's storefront adapter, an inline script calling `modelContext` `registerTool`, or a `<form toolname>`. A script whose URL mentions webmcp scores 60. A Hydrogen storefront that renders ShopifyScripts with no static marker is unscored (`runtime-only`): its tools load in the browser. The `WebMCP-Available` header and `<meta name="webmcp">` no longer count.
- **Markdown** sends `Accept: text/markdown` to the homepage and the sampled product page; each counts when it answers `text/markdown` with a body that isn't HTML. A product page that 404s for Markdown but loads as HTML is called out. When the homepage returns Markdown but the product page request was blocked, the check is unscored; a homepage without Markdown fails it either way.
