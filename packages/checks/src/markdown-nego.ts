import type { Check, CheckContext } from "./types.js";
import { blockOf, blockedResult, fetchText, looksLikeHtml, type Fetched } from "./util/http.js";
import { samplePdp } from "./util/pdp.js";

const MARKDOWN = { headers: { Accept: "text/markdown" } };

type PageResult = { ok: boolean; status: number; contentType: string; note: string };

/** A Markdown answer needs the header and a body that isn't an HTML page. */
function judge(label: string, res: Fetched, htmlStatus?: number): PageResult {
  const base = { status: res.status, contentType: res.contentType };
  if (res.status === 404 && htmlStatus === 200) {
    return { ...base, ok: false, note: `the ${label} answered HTTP 404 when asked for Markdown, though it loads as HTML` };
  }
  if (res.status < 200 || res.status >= 300) {
    return { ...base, ok: false, note: `the ${label} answered HTTP ${res.status}` };
  }
  if (res.contentType !== "text/markdown" && res.contentType !== "text/x-markdown") {
    return { ...base, ok: false, note: `the ${label} returned ${res.contentType || "no content type"}` };
  }
  if (looksLikeHtml(res.body)) {
    return { ...base, ok: false, note: `the ${label} said text/markdown but sent an HTML page` };
  }
  return { ...base, ok: true, note: `the ${label} returned Markdown` };
}

async function markdownOf(ctx: Pick<CheckContext, "fetch">, url: string): Promise<Fetched> {
  return fetchText(ctx, url, MARKDOWN);
}

/**
 * Agents that send Accept: text/markdown should get Markdown, not HTML
 * (https://developers.cloudflare.com/fundamentals/reference/markdown-for-agents/).
 * Checks the homepage and the sampled product page.
 */
export const markdownNegoCheck: Check = {
  id: "markdown-nego",
  name: "Markdown for agents (homepage and product page)",
  category: "content",
  severity: "nice-to-have",
  async run(ctx) {
    const homeRes = await markdownOf(ctx, ctx.origin);
    const homeBlock = blockOf(homeRes);
    if (homeBlock) return blockedResult(homeBlock);
    const results: PageResult[] = [judge("homepage", homeRes)];

    const pdp = await samplePdp(ctx);
    let pdpBlock = pdp.kind === "blocked" ? pdp.block : null;
    if (pdp.kind === "ok") {
      const pdpRes = await markdownOf(ctx, pdp.url);
      pdpBlock = blockOf(pdpRes);
      if (!pdpBlock) results.push(judge("product page", pdpRes, 200));
    }
    // A homepage without Markdown fails the check either way; a passing one
    // can't pass it while the product page is unknown.
    if (pdpBlock && results[0]!.ok) return blockedResult(pdpBlock, { homepage: results[0] });

    const passedPages = results.filter((r) => r.ok).length;
    const score = Math.round((100 * passedPages) / results.length);
    return {
      passed: score >= 60,
      score,
      detail: `With Accept: text/markdown, ${results.map((r) => r.note).join("; ")}.`,
      evidence: {
        homepage: results[0],
        productPage: results[1] ?? null,
        sampledPdp: pdp.kind === "ok" ? pdp.url : null,
      },
      fixHint:
        passedPages < results.length
          ? "Answer Accept: text/markdown with a Markdown version of your pages (Content-Type: text/markdown and a Markdown body). Markdown is smaller and simpler for agents to read than HTML."
          : undefined,
    };
  },
};
