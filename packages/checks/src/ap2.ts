import type { Check } from "./types.js";
import { blockedResult } from "./util/http.js";
import { infoResult } from "./util/info.js";
import { loadUcp } from "./util/ucp.js";

/**
 * AP2 (Agent Payments Protocol) mandates reach commerce through UCP as a
 * payment extension
 * (https://ucp.dev/2026-08-25/specification/payment/extensions/ap2-mandates/).
 * Read from the UCP profile's capabilities; any capability naming ap2
 * counts, since the exact identifier wasn't confirmed. Information only.
 */
export const ap2Check: Check = {
  id: "ap2",
  name: "AP2 mandates through UCP",
  category: "commerce",
  severity: "info",
  async run(ctx) {
    const ucp = await loadUcp(ctx);
    if (ucp.kind === "blocked") return blockedResult(ucp.block);
    if (ucp.kind !== "ok") return infoResult(false, "No UCP profile, so no AP2 extension to read.");
    const ap2 = ucp.profile.capabilities.filter((c) => /ap2/i.test(c));
    return ap2.length > 0
      ? infoResult(true, `The UCP profile declares AP2: ${ap2.join(", ")}.`, { capabilities: ap2 })
      : infoResult(false, "The UCP profile doesn't declare an AP2 mandate extension.", { capabilities: [] });
  },
};
