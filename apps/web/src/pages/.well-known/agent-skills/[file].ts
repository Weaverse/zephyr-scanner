import type { APIRoute } from "astro";
import { agentSkillsIndex } from "@agent-ready/discovery";
import { documentResponse } from "../../../lib/agent";

// Agent Skills Discovery v0.2.0 index; each digest is over the served SKILL.md.
// A dynamic segment because Astro serves a file named index.json.ts at
// /.well-known/agent-skills.json instead of .../agent-skills/index.json.
export const GET: APIRoute = async ({ params, request }) => {
  if (params.file !== "index.json") return new Response("Not found", { status: 404 });
  return documentResponse(request, JSON.stringify(await agentSkillsIndex()), "application/json");
};
export const HEAD = GET;
