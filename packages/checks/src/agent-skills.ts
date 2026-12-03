import type { Check } from "./types.js";
import { fetchText, looksLikeHtml } from "./util/http.js";
import { probeJsonDocument } from "./util/info.js";

/**
 * Agent Skills index at /.well-known/agent-skills/index.json (Cloudflare
 * draft, https://github.com/cloudflare/agent-skills-discovery-rfc). Shopify
 * instead points agents to its Shop skill (SKILL.md) from agents.md.
 * Information only.
 */
export const agentSkillsCheck: Check = {
  id: "agent-skills",
  name: "Agent Skills index",
  category: "discoverability",
  severity: "info",
  async run(ctx) {
    const result = await probeJsonDocument(
      ctx,
      new URL("/.well-known/agent-skills/index.json", ctx.origin).toString(),
      { name: "Agent Skills index", note: "The index format is a draft." },
    );
    if (result.unscored) return result;
    const agentsMd = await fetchText(ctx, new URL("/agents.md", ctx.origin).toString());
    const linksSkill = agentsMd.status === 200 && !looksLikeHtml(agentsMd.body) && /SKILL\.md/i.test(agentsMd.body);
    return linksSkill
      ? {
          ...result,
          detail: `${result.detail} agents.md points agents to a skill (SKILL.md).`,
          evidence: { ...(result.evidence as object), agentsMdLinksSkill: true },
        }
      : result;
  },
};
