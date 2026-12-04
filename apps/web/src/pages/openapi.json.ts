import type { APIRoute } from "astro";
import { OPENAPI_DOCUMENT, OPENAPI_MEDIA_TYPE } from "@agent-ready/discovery";
import { documentResponse } from "../lib/agent";

// OpenAPI 3.1 description of api.isyourstoreagentready.com (docs/api.md is the contract).
export const GET: APIRoute = ({ request }) =>
  documentResponse(request, JSON.stringify(OPENAPI_DOCUMENT), OPENAPI_MEDIA_TYPE);
export const HEAD = GET;
