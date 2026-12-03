import { defineMiddleware } from "astro:middleware";
import { canonicalRedirect } from "./lib/redirect";

// Runs for every page (output: "server"), so the old zephyr.build hosts and
// www get a 301 to https://isyourstoreagentready.com.
export const onRequest = defineMiddleware((context, next) => {
  return canonicalRedirect(context.url) ?? next();
});
