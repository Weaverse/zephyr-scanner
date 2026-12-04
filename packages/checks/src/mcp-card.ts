import type { Check } from "./types.js";
import { blockedResult } from "./util/http.js";
import { infoResult, probeJsonDocument } from "./util/info.js";
import { loadUcp, mcpEndpoints } from "./util/ucp.js";

/**
 * MCP server cards (SEP-2127, https://modelcontextprotocol.io/seps/2127-mcp-server-cards)
 * sit at the MCP endpoint (`{endpoint}/server-card`), not under /.well-known,
 * so the endpoint comes from the store's UCP profile. Information only.
 */
export const mcpCardCheck: Check = {
  id: "mcp-card",
  name: "MCP server card",
  category: "commerce",
  severity: "info",
  async run(ctx) {
    const ucp = await loadUcp(ctx);
    if (ucp.kind === "blocked") return blockedResult(ucp.block);
    const endpoint = ucp.kind === "ok" ? mcpEndpoints(ucp.profile)[0] : undefined;
    if (!endpoint) {
      return infoResult(false, "No MCP endpoint is advertised in a UCP profile, so there is no server card to look for.");
    }
    const url = `${endpoint.replace(/\/+$/, "")}/server-card`;
    return probeJsonDocument(ctx, url, {
      name: "MCP server card",
      note: `Server cards sit at the MCP endpoint your UCP profile advertises (${endpoint}).`,
      password: {
        hint: "Remove the storefront password from the Shopify store behind your MCP endpoint so agents can reach it. The password counts once, under Shopify Catalog eligibility.",
        permalinkEndpoint: ucp.kind === "ok" ? ucp.profile.permalinkEndpoint : undefined,
      },
    });
  },
};
