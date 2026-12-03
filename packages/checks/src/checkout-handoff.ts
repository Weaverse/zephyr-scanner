import type { Check } from "./types.js";
import { blockOf, blockedResult, fetchText, redactLocation } from "./util/http.js";

export const checkoutHandoffCheck: Check = {
  id: "checkout-handoff",
  name: "Checkout handoff URL accessible",
  category: "checkout",
  severity: "important",
  async run(ctx) {
    const url = new URL("/checkout", ctx.origin).toString();
    const res = await fetchText(ctx, url, { redirect: "manual" });
    const block = blockOf(res);
    if (block) return blockedResult(block);

    const status = res.status;
    const rawLocation = res.headers.get("location");
    const location = rawLocation ? redactLocation(new URL(rawLocation, url)) : undefined;

    // 200 → checkout page renders directly. 30x → redirect, usually to login or cart.
    // Both are acceptable: the route exists. 404/410/5xx → fail.
    if (status >= 200 && status < 400) {
      return {
        passed: true,
        score: status === 200 ? 100 : 80,
        detail: `GET /checkout → ${status}${location ? ` (redirects to ${location})` : ""}.`,
        evidence: { status, location },
      };
    }

    return {
      passed: false,
      score: 0,
      detail: `GET /checkout → ${status}. No handoff route detected.`,
      evidence: { status },
      fixHint:
        "Expose a stable /checkout URL so agents can hand off a session. Shopify provides this out of the box; custom storefronts must wire it explicitly.",
    };
  },
};
