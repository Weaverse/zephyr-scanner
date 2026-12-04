# Scoring Rubric (methodology v2.1, Dec 2026)

## Severity weights

| Severity | Weight | Checks |
|---|---|---|
| `critical` | **3** | UCP profile, headless storefront wiring, Product JSON-LD |
| `important` | **2** | Product variants, cart permalink, robots.txt agent access, Shopify Catalog eligibility, sitemap |
| `nice-to-have` | **1** | agents.md or llms.txt, WebMCP, Markdown, Open Graph |
| `info` | **0** | Emerging protocols: MCP server card, ACP, ARD manifest, Agent Skills index, AP2, hreflang. Shown on every report, never scored. |

## Per-check scoring

Each check returns a **0-100** score, not just pass/fail. This lets us reward partial implementations (e.g. a robots.txt that blocks 2 of the 11 AI agents still earns part of the access points, but stays below the pass mark).

Pattern:
```ts
function score(): number {
  // 0   = absent / broken
  // 50  = present but incomplete
  // 80  = present + correct, missing optional fields
  // 100 = full compliance
}
```

`passed` is derived: `score >= threshold`, where threshold defaults to 60.

## Overall formula

Sums run over **scored** checks only: severity other than `info`, and no `unscored` reason:

```
weightedSum  = Σ (check.score × severityWeight[check.severity])
maxPossible  = Σ (100 × severityWeight[check.severity])
overall      = round((weightedSum / maxPossible) × 100)
```

## Category sub-scores

Same formula scoped to each category, over its scored checks. Each category's sub-score is independent — a store can score 100 in `product-data` and 0 in `commerce`.

| Category | Scored checks | Max weight |
|---|---|---|
| commerce | UCP profile (3), headless wiring (3), Catalog eligibility (2), WebMCP (1) | 9 |
| product-data | Product JSON-LD (3), variants (2), Open Graph (1) | 6 |
| checkout | cart permalink (2) | 2 |
| discoverability | robots.txt (2), sitemap (2) | 4 |
| content | agents.md or llms.txt (1), Markdown (1) | 2 |

## Grade thresholds

| Overall | Grade | Color (UI) |
|---|---|---|
| 90-100 | A | emerald |
| 75-89 | B | green |
| 60-74 | C | yellow |
| 40-59 | D | orange |
| 0-39 | F | red |

## Tie-breakers (leaderboard)

Rank each domain's latest visible, complete scan in the selected period, from scoring v2 onward. Sort by overall score (or the selected category's score), then by most recent scan time. A domain with only v1 scores returns to the leaderboard after a complete rescan. Its existing result page and badge are still available.

## Checks the scanner couldn't evaluate

A result with `unscored` set contributes **0** to the weighted sum **and 0** to the max possible, so it neither helps nor hurts. That covers:

- `rate-limited`: the store answered HTTP 429, or 503 with `Retry-After` (after one retry within the scan, once the scan's pause for the 429 ends)
- `blocked`: HTTP 401/403 without a JSON body, or a bot challenge page (Cloudflare, Vercel, AWS WAF, DataDome, HUMAN markers)
- `unreachable`: the request failed or timed out (8 s)
- `no-sample`: nothing to test with, for example no product variant for the cart permalink
- `runtime-only`: the signal only exists after the page's JavaScript runs (WebMCP tools that Hydrogen's ShopifyScripts loads in the browser)
- `password`: the Shopify store at the UCP profile's permalink endpoint, on another host than the storefront, shows a password page, and the request leads to it (cart permalink, MCP server card; for headless storefront wiring only its `/buy` part is left out). A storefront password counts once, in Shopify Catalog eligibility, which checks that store. A password page it doesn't see, and a storefront whose own homepage is the password page, are scored as before. Shopify's development stores are always password protected ([Shopify](https://shopify.dev/docs/storefronts/themes/tools/development-stores)).
- `error`: the check threw

Such results read "Couldn't check: ..." and explain why; they never say "not found". `score.unscored` counts them and each category reports its own `unscored` count. A category with no scored checks is left out of `score.categories`.

If less than half of the possible weight could be scored, `score.incomplete` is true. The scan is still returned (with a "Partial result" banner) but is not written to the leaderboard, so a rate-limited rescan never replaces a complete result.

`meta.limitedCoverage` (fewer than 10 checks live) is a v0 leftover and is always false now.

## Rationale

- **Weights follow what AI shopping agents use in Dec 2026.** UCP and the store's own agent wiring decide whether an agent can find the store's services and hand a cart to checkout, and product data decides whether it can read price and availability, so those are critical. A standard Shopify store with complete product data scores A; a headless store whose UCP profile or `/buy` permalink is missing on its own domain cannot.
- **Unproven protocols don't move the score.** MCP server cards, ACP, x402/MPP and hreflang are shown in an Emerging protocols panel. When the evidence changes, a check can move into the score in a later methodology version.
- **Per-check granularity (0-100, not boolean)** because real-world stores are rarely all-or-nothing. Reward partial wins.
- **A-F grades** because consumers parse letter grades faster than 0-100. Twitter shares will say "A" not "92".
- **v1 (May 2026)** used 15 checks with UCP, MCP card, ACP, x402 and WebMCP all scored; no store could pass the last four, so the best stores topped out around C.
