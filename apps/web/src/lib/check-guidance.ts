import { REPOSITORY_URL, SITE_ORIGIN } from "@agent-ready/discovery";
import type { CheckResult } from "./api";
import type { PromptFix } from "./fix-prompt";
import { scored } from "./methodology";

// May reports include retired checks and older probes under some of today's IDs.
// Point them at the May check matrix and protocol briefs, not the current spec.
const MAY_DOCS = `${REPOSITORY_URL}/blob/14ec4da22c2f52bca2f7c84244a4440c434f775a/docs`;
const MAY_CHECKS: Record<string, [string, string?]> = {
  "robots-txt": ["Bot names and the Sitemap directive in robots.txt."],
  "sitemap-xml": ["A valid XML sitemap at /sitemap.xml."],
  "llms-txt": ["A manifest for agents at /llms.txt."],
  "ucp-profile": ["A UCP profile advertised on the homepage or served at /.well-known/ucp.", "ucp"],
  "mcp-card": ["An MCP server card at a well-known path.", "mcp"],
  "acp-markers": ["The /checkout_sessions endpoint, its API-Version header and an ACP link on the homepage.", "acp"],
  "x402-headers": ["A payment requirements header or an x402 manifest.", "x402"],
  "webmcp-or-trusted-agent": ["WebMCP signals in the homepage headers, meta tags and scripts.", "webmcp"],
  "product-jsonld": ["A Product node with name, image, description and offers in the product page's JSON-LD."],
  "product-variants": ["Variants, prices and availability in Product JSON-LD offers."],
  "og-twitter": ["Open Graph and Twitter card tags on a product page."],
  "cart-permalink": ["The store's cart permalink response."],
  "checkout-handoff": ["A reachable /checkout URL."],
  "markdown-nego": ["The homepage's content type when asked for text/markdown."],
  hreflang: ["Language and region alternates on the homepage."],
};

/** Only the definitions for this scan's scored failures are sent to the browser. */
export function promptFix(check: CheckResult, methodology: string): PromptFix {
  let { name, detail, fixHint: hint } = check;
  if (methodology === "v1") {
    let [looksFor, brief] = Object.hasOwn(MAY_CHECKS, check.id) ? MAY_CHECKS[check.id]! : [name];
    let docs = [`${MAY_DOCS}/CHECKS.md`];
    if (brief) docs.push(`${MAY_DOCS}/specs/${brief}.md`);
    return { name, looksFor, detail, hint, docs };
  }
  let entry = scored.find((item) => item.id === check.id);
  let url = `${SITE_ORIGIN}/methodology`;
  return {
    name, detail, hint,
    looksFor: entry?.checks ?? name,
    docs: entry ? [`${url}#${entry.id}`, ...entry.sources.map((source) => source.href)] : [url],
  };
}
