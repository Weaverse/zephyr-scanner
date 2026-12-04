import { defineMiddleware } from "astro:middleware";
import { withAgentSupport } from "./lib/agent";
import { canonicalRedirect } from "./lib/redirect";

// Runs for every page (output: "server"): the old zephyr.build hosts and www
// get a 301 to https://isyourstoreagentready.com, and every HTML page gets the
// Link header for agents and a Markdown version for Accept: text/markdown.
export const onRequest = defineMiddleware(async (context, next) => {
  return canonicalRedirect(context.url) ?? withAgentSupport(context.request, await next());
});
