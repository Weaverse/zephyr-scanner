import { describe, expect, it } from "vitest";
import { mcpCardCheck } from "../src/mcp-card.js";
import { acpCheck } from "../src/acp.js";
import { ap2Check } from "../src/ap2.js";
import { agentSkillsCheck } from "../src/agent-skills.js";
import { runCheck } from "../src/index.js";
import { ctxFor, fixture } from "./helpers/mock-fetch.js";

const ucp = { body: fixture("ucp-profile", "profile-shopify-2026-08-25.json"), headers: { "content-type": "application/json" } };
const jsonDoc = (body: unknown) => ({ body: JSON.stringify(body), headers: { "content-type": "application/json" } });

describe("emerging protocol checks (information only)", () => {
  it("look for the MCP server card at the endpoint the UCP profile advertises, not under .well-known", async () => {
    const calls: string[] = [];
    const r = await runCheck(
      mcpCardCheck,
      ctxFor({ "/.well-known/ucp": ucp }, "https://example.com", calls),
    );
    expect(mcpCardCheck.severity).toBe("info");
    expect(r.passed).toBe(false);
    expect(r.unscored).toBeUndefined();
    expect(calls).toContain("https://example-store.myshopify.com/api/ucp/mcp/server-card");
    expect(calls.some((c) => c.includes("/.well-known/mcp"))).toBe(false);
  });

  it("say they couldn't check the MCP server card when it redirects to the password page of the Shopify store behind the storefront", async () => {
    const r = await runCheck(
      mcpCardCheck,
      ctxFor({
        "/.well-known/ucp": ucp,
        "https://example-store.myshopify.com/api/ucp/mcp/server-card": {
          body: "",
          status: 302,
          headers: { location: "https://example-store.myshopify.com/password" },
        },
        "https://example-store.myshopify.com/password": "<html>Opening soon</html>",
      }),
    );
    expect(r.unscored).toBe("password");
    expect(r.detail).toBe(
      "Couldn't check: https://example-store.myshopify.com/api/ucp/mcp/server-card redirected to the storefront password page of example-store.myshopify.com. This check is left out of the score.",
    );
    expect(r.fixHint).toMatch(/The password counts once, under Shopify Catalog eligibility\.$/);
  });

  it("report an ACP discovery document as found", async () => {
    const r = await runCheck(acpCheck, ctxFor({ "/.well-known/acp.json": jsonDoc({ version: "2026-04-17" }) }));
    expect(r.passed).toBe(true);
  });

  it("read AP2 from the UCP profile's capabilities", async () => {
    const profile = JSON.parse(ucp.body);
    profile.ucp.capabilities["dev.ucp.common.payment.ap2_mandate"] = [{ version: "2026-08-25" }];
    const r = await runCheck(ap2Check, ctxFor({ "/.well-known/ucp": jsonDoc(profile) }));
    expect(r.passed).toBe(true);
    expect(r.detail).toMatch(/ap2_mandate/);
  });

  it("note when agents.md points to a skill instead of an Agent Skills index", async () => {
    const r = await runCheck(
      agentSkillsCheck,
      ctxFor({
        "/agents.md": { body: "Use the [Shop skill](https://shop.com/SKILL.md).", headers: { "content-type": "text/markdown" } },
      }),
    );
    expect(r.passed).toBe(false);
    expect(r.detail).toMatch(/agents\.md points agents to a skill/);
  });
});
