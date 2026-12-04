import type { APIRoute } from "astro";
import { CHECK_STORE_SKILL } from "@agent-ready/discovery";
import { documentResponse } from "../../../../lib/agent";

// Served byte for byte: the index's digest is the SHA-256 of this text.
export const GET: APIRoute = ({ request }) =>
  documentResponse(request, CHECK_STORE_SKILL.markdown, "text/markdown; charset=utf-8");
export const HEAD = GET;
