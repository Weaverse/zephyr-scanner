import type { Check } from "./types.js";
import { probeJsonDocument } from "./util/info.js";

/**
 * Agentic Commerce Protocol discovery document (/.well-known/acp.json, added
 * in the 2026-04-17 spec; the discovery RFC is still a proposal). OpenAI is
 * moving away from standalone Instant Checkout and Shopify catalogs reach
 * ChatGPT without setup (https://chatgpt.com/merchants/), so nothing ACP
 * specific is expected on a Shopify store's domain. Information only.
 */
export const acpCheck: Check = {
  id: "acp",
  name: "Agentic Commerce Protocol (ACP)",
  category: "commerce",
  severity: "info",
  async run(ctx) {
    return probeJsonDocument(ctx, new URL("/.well-known/acp.json", ctx.origin).toString(), {
      name: "ACP discovery document",
      note: "Shopify stores don't need one: their catalogs reach ChatGPT through Shopify.",
    });
  },
};
