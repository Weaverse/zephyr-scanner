import type { APIRoute } from "astro";
import { AI_CATALOG, AI_CATALOG_MEDIA_TYPE } from "@agent-ready/discovery";
import { documentResponse } from "../../lib/agent";

// The ARD manifest at its predecessor path, which isitagentready.com and AI
// Catalog readers fetch (/.well-known/ard.json serves the same document).
// application/json by default, as those scanners expect;
// application/ai-catalog+json for clients that ask for it.
export const GET: APIRoute = ({ request }) =>
  documentResponse(request, JSON.stringify(AI_CATALOG), "application/json", AI_CATALOG_MEDIA_TYPE);
export const HEAD = GET;
