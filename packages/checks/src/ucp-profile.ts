import type { Check } from "./types.js";
import { blockOf, blockedResult } from "./util/http.js";
import { fetchHome, ucpLinkOf } from "./util/home.js";
import { UCP_CURRENT_VERSION, UCP_KNOWN_VERSIONS, loadUcp } from "./util/ucp.js";

/** Capabilities an agent needs to shop: find products, build a cart, check out, follow the order. */
export const CORE_CAPABILITIES: ReadonlyArray<[string, string]> = [
  ["dev.ucp.shopping.catalog.search", "catalog search"],
  ["dev.ucp.shopping.catalog.lookup", "catalog lookup"],
  ["dev.ucp.shopping.cart", "cart"],
  ["dev.ucp.shopping.checkout", "checkout"],
  ["dev.ucp.shopping.order", "order"],
  ["dev.ucp.shopping.permalink", "permalink"],
  ["dev.ucp.common.ask", "Ask"],
];

// Valid 2026-08-25 shape 40, released version 15, MCP or REST endpoint 15,
// core capabilities 15 (pro rata), rel="ucp" advertised 15.
const SHAPE_POINTS = 40;
const PART_POINTS = 15;

export const ucpProfileCheck: Check = {
  id: "ucp-profile",
  name: "UCP profile (2026-08-25)",
  category: "commerce",
  severity: "critical",
  async run(ctx) {
    const loaded = await loadUcp(ctx);
    if (loaded.kind === "blocked") return blockedResult(loaded.block);
    if (loaded.kind === "missing") {
      return {
        passed: false,
        score: 0,
        detail: `No UCP profile: ${loaded.detail}.`,
        evidence: { profileUrl: loaded.url, status: loaded.status },
        fixHint:
          "Serve your UCP profile at /.well-known/ucp. Shopify themes and Hydrogen storefronts on Oxygen get one automatically; other headless storefronts must serve or proxy it (see Headless storefront wiring).",
      };
    }

    const profile = loaded.profile;
    if (profile.missing.length > 0) {
      return {
        passed: false,
        score: 10,
        detail: `${profile.url} is JSON but not the UCP ${UCP_CURRENT_VERSION} profile shape (missing ${profile.missing.join(", ")}).`,
        evidence: { profileUrl: profile.url, missing: profile.missing },
        fixHint: `Serve the UCP ${UCP_CURRENT_VERSION} profile shape: a ucp object with version, services and payment_handlers (empty registries are fine).`,
      };
    }

    const home = await fetchHome(ctx);
    const homeKnown = !blockOf(home) && home.status >= 200 && home.status < 300;
    const relUcp = homeKnown ? ucpLinkOf(home) : null;

    const versionKnown = UCP_KNOWN_VERSIONS.has(profile.version ?? "");
    const endpoint = profile.services.find(
      (s) => (s.transport === "mcp" || s.transport === "rest") && s.endpoint,
    );
    const present = CORE_CAPABILITIES.filter(([id]) => profile.capabilities.includes(id));
    const missingCaps = CORE_CAPABILITIES.filter(([id]) => !profile.capabilities.includes(id));

    let points = SHAPE_POINTS;
    let available = SHAPE_POINTS + PART_POINTS * 3;
    if (versionKnown) points += PART_POINTS;
    if (endpoint) points += PART_POINTS;
    points += (PART_POINTS * present.length) / CORE_CAPABILITIES.length;
    if (homeKnown) {
      available += PART_POINTS;
      if (relUcp) points += PART_POINTS;
    }
    const score = Math.round((points / available) * 100);

    const hints: string[] = [];
    if (!versionKnown) hints.push(`Use a released UCP version (${UCP_CURRENT_VERSION} is current).`);
    if (!endpoint) hints.push("Advertise an MCP or REST service endpoint in ucp.services so agents can connect.");
    if (missingCaps.length > 0) {
      hints.push(`Advertise ${missingCaps.map(([, label]) => label).join(", ")} in ucp.capabilities.`);
    }
    if (homeKnown && !relUcp) {
      hints.push(
        'Point agents to the profile with a Link: </.well-known/ucp>; rel="ucp" response header or a <link rel="ucp" href="/.well-known/ucp"> tag.',
      );
    }

    const relText = relUcp
      ? relUcp.source === "header"
        ? 'rel="ucp" in the Link header'
        : 'rel="ucp" in a <link> tag'
      : homeKnown
        ? 'no rel="ucp" link'
        : 'rel="ucp" not checked (homepage unavailable)';
    return {
      passed: score >= 60,
      score,
      detail: `UCP profile version ${profile.version} at ${profile.url}: ${endpoint ? `${endpoint.transport} endpoint` : "no MCP or REST endpoint"}, ${present.length} of ${CORE_CAPABILITIES.length} core capabilities, ${profile.paymentHandlers} payment handlers, ${relText}.`,
      evidence: {
        profileUrl: profile.url,
        version: profile.version,
        versionKnown,
        services: profile.services,
        capabilities: profile.capabilities,
        coreCapabilities: {
          present: present.map(([id]) => id),
          missing: missingCaps.map(([id]) => id),
        },
        paymentHandlers: profile.paymentHandlers,
        signingKeys: profile.signingKeys,
        relUcp,
      },
      fixHint: hints.length > 0 ? hints.join(" ") : undefined,
    };
  },
};
