import type { APIRoute } from "astro";
import { API_CATALOG, API_CATALOG_MEDIA_TYPE } from "@agent-ready/discovery";
import { documentResponse } from "../../lib/agent";

// RFC 9727 API catalog: application/linkset+json with the RFC 9727 profile.
export const GET: APIRoute = ({ request }) =>
  documentResponse(request, JSON.stringify(API_CATALOG), API_CATALOG_MEDIA_TYPE);
export const HEAD = GET;
