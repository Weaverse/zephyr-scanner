import type { Check } from "./types.js";
import { blockOf, blockedResult, fetchText, unscoredResult } from "./util/http.js";
import { detectStack, rendersShopifyScripts } from "./util/home.js";

const INLINE_SCRIPT_RE = /<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
const SCRIPT_SRC_RE = /<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi;
const TOOL_FORM_RE = /<form\b[^>]*\btoolname\s*=\s*["'][^"']+["'][^>]*>/i;
// Shopify's storefront WebMCP adapter, present on Liquid themes since Aug 2026.
const SHOPIFY_ADAPTER_RE = /shopify:webmcp_adapter_loaded|\/shopifycloud\/storefront\/assets\/storefront\/webmcp-/;

/**
 * WebMCP lets a page register tools for browser agents, imperatively with
 * document.modelContext.registerTool() or declaratively with
 * <form toolname tooldescription> (https://developer.chrome.com/docs/ai/webmcp).
 * Shopify adds its adapter to Liquid themes and loads it from ShopifyScripts
 * on Hydrogen (https://shopify.dev/changelog/posts/webmcp-liquid-hydrogen).
 */
export const webmcpCheck: Check = {
  id: "webmcp",
  name: "WebMCP tools for browser agents",
  category: "commerce",
  severity: "nice-to-have",
  async run(ctx) {
    const home = await fetchText(ctx, ctx.origin);
    const block = blockOf(home);
    if (block) return blockedResult(block);
    if (home.status < 200 || home.status >= 300) {
      return {
        passed: false,
        score: 0,
        detail: `Homepage returned HTTP ${home.status}.`,
        fixHint: "Make your homepage reachable so browser agents can load its WebMCP tools.",
      };
    }

    const html = home.body;
    const shopifyAdapter = SHOPIFY_ADAPTER_RE.test(html);
    let imperative = false;
    for (const m of html.matchAll(INLINE_SCRIPT_RE)) {
      const body = m[1] ?? "";
      if (SHOPIFY_ADAPTER_RE.test(body)) continue; // counted as the adapter
      if (/modelContext/.test(body) && /registerTool/.test(body)) {
        imperative = true;
        break;
      }
    }
    const declarative = TOOL_FORM_RE.test(html);
    const webmcpScript = [...html.matchAll(SCRIPT_SRC_RE)].some((m) => /webmcp/i.test(m[1] ?? ""));
    const evidence = { shopifyAdapter, imperative, declarative, webmcpScript };

    if (shopifyAdapter || imperative || declarative) {
      const found = [
        ...(shopifyAdapter ? ["Shopify's WebMCP adapter"] : []),
        ...(imperative ? ["a modelContext.registerTool() call"] : []),
        ...(declarative ? ["a form with a toolname attribute"] : []),
      ];
      return {
        passed: true,
        score: 100,
        detail: `The homepage registers WebMCP tools: ${found.join(", ")}.`,
        evidence,
      };
    }
    if (webmcpScript) {
      return {
        passed: true,
        score: 60,
        detail: "The homepage loads a script whose name mentions WebMCP, but no tool registration is visible in the HTML.",
        evidence,
        fixHint:
          "Register tools with document.modelContext.registerTool(), or mark forms with toolname and tooldescription attributes.",
      };
    }
    if (rendersShopifyScripts(home) && detectStack(home) !== "liquid") {
      return unscoredResult(
        "runtime-only",
        "Couldn't check: this storefront renders Hydrogen's ShopifyScripts, which loads Shopify's WebMCP tools in the browser on Hydrogen 2026.10 and later. An HTTP scan can't see tools added at runtime. This check is left out of the score.",
        "To confirm, open the store in a browser with WebMCP enabled. ShopifyScripts loads the tools unless webMcp is set to false.",
        evidence,
      );
    }
    return {
      passed: false,
      score: 0,
      detail: "No WebMCP tool registration found in the homepage HTML.",
      evidence,
      fixHint:
        "Register tools for browser agents with document.modelContext.registerTool(), or mark forms with toolname and tooldescription attributes. Shopify themes get Shopify's WebMCP tools automatically; Hydrogen storefronts load them by rendering ShopifyScripts.",
    };
  },
};
