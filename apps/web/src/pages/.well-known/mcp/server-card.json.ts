import type { APIRoute } from "astro";
import { MCP_SERVER_CARD, SERVER_CARD_MEDIA_TYPE } from "@agent-ready/discovery";
import { documentResponse } from "../../../lib/agent";

// The API's MCP server card, where agents and scanners look for it on this origin.
export const GET: APIRoute = ({ request }) =>
  documentResponse(request, JSON.stringify(MCP_SERVER_CARD), "application/json", SERVER_CARD_MEDIA_TYPE);
export const HEAD = GET;
