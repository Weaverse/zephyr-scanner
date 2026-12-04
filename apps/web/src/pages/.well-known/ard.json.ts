import type { APIRoute } from "astro";
import { AI_CATALOG } from "@agent-ready/discovery";
import { documentResponse } from "../../lib/agent";

// The ARD manifest at the path ARD consumers must fetch (ARD v0.91, section
// 5.1). The same document is at /.well-known/ai-catalog.json, its predecessor.
export const GET: APIRoute = ({ request }) => documentResponse(request, JSON.stringify(AI_CATALOG), "application/json");
export const HEAD = GET;
