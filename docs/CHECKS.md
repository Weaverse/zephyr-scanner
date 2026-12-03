# Check Matrix

Status: 🚧 draft — **all 15 checks live** after Day 5. Spec briefs at `docs/specs/`.

| # | Check | Category | Severity | Status |
|---|-------|----------|----------|--------|
| 1 | robots.txt allows AI agents | discoverability | important | ✅ v0, access-based Dec 2026 |
| 2 | sitemap.xml valid | discoverability | important | ✅ v0 |
| 3 | llms.txt manifest (Markdown or plain text, not HTML) | content | nice-to-have | ✅ v0, Dec 2026 |
| 4 | UCP profile at `/.well-known/ucp` | commerce | critical | ✅ Day 4 |
| 5 | MCP server card discoverable | commerce | critical | ✅ Day 4 |
| 6 | ACP compliance markers | commerce | important | ✅ Day 5 |
| 7 | x402 payment headers | commerce | nice-to-have | ✅ Day 5 |
| 8 | schema.org Product JSON-LD on PDP | product-data | critical | ✅ Day 2 |
| 9 | Variant/pricing/availability clarity in JSON-LD | product-data | important | ✅ Day 2 |
| 10 | Cart permalink hands off to checkout (real variant) | checkout | important | ✅ Day 3, Dec 2026 |
| 11 | Checkout handoff URL accessible | checkout | important | ✅ Day 3 |
| 12 | Markdown content negotiation | content | nice-to-have | ✅ Day 3 |
| 13 | Open Graph + Twitter card on PDP | product-data | nice-to-have | ✅ Day 2 |
| 14 | Hreflang / locale signals | discoverability | nice-to-have | ✅ Day 3 |
| 15 | WebMCP opt-in / trusted-agent signal | commerce | nice-to-have | ✅ Day 5 |

## How checks read responses (Dec 2026)

- **One request per URL per scan.** `runAll` shares a per-scan fetch between checks, caps it at 4 requests in flight, and times out each request after 8 s. A 429 pauses the whole scan for its `Retry-After` (capped at 3 s, at most 6 s of pauses per scan) and the URL is retried once.
- **Couldn't check is not a failure.** A 429, a 401/403 without a JSON body, a bot challenge page, a timeout or a crash marks the check `unscored` with the reason; it is left out of the score (see `docs/scoring.md`).
- **robots.txt (#1)** is evaluated per RFC 9309 for 11 AI agents on `/` and `/products/`: search agents OAI-SearchBot, Claude-SearchBot, PerplexityBot, Amzn-SearchBot, Meta-WebIndexer; user-triggered agents ChatGPT-User, Claude-User, Perplexity-User, Google-Agent, Amzn-User, meta-externalfetcher. Allowed by their own group or by `User-agent: *` both count. All allowed: 90, plus 10 for a `Sitemap:` line. Any blocked: at most 50 plus the Sitemap points, so the check fails. No robots.txt (4xx) or an HTML page: everyone is allowed by default (90). 5xx: 0, since crawlers then assume full disallow.
- **llms.txt (#3)** must be `text/markdown` or `text/plain` and not an HTML page.
- **Product sampling (#8, #9, #10, #13)** takes the first product URL from the product sitemap, skipping gift cards. A sitemap without product URLs is reported as such instead of judging another page.
- **Cart permalink (#10)** finds a real variant ID on the sampled product page (JSON-LD offer URLs, the add-to-cart form, variant IDs in the page data, then `/products/{handle}.js`), requests `/cart/{id}:1` without following redirects, and passes when the store redirects to a cart or checkout. Redirect locations are stored without their checkout tokens.

