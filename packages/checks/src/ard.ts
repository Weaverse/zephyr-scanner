import type { Check } from "./types.js";
import { probeJsonDocument } from "./util/info.js";

/**
 * Agentic Resource Discovery manifest at /.well-known/ard.json (ARD v0.91,
 * status: proposal, https://agenticresourcediscovery.org/spec/). Information only.
 */
export const ardCheck: Check = {
  id: "ard-manifest",
  name: "ARD manifest",
  category: "discoverability",
  severity: "info",
  async run(ctx) {
    return probeJsonDocument(ctx, new URL("/.well-known/ard.json", ctx.origin).toString(), {
      name: "ARD manifest",
      note: "Agentic Resource Discovery (ARD) is still a proposal.",
    });
  },
};
