import { API_ORIGIN, resultPageUrl } from "@agent-ready/discovery";

/**
 * The badge snippet merchants paste on their store. The image comes straight
 * from the API, the badge's source, so it works without the website in the
 * path; the main-domain /badge URL older snippets use serves it too.
 */
export function badgeEmbed(domain: string, grade: string, score: number): string {
  return `<a href="${resultPageUrl(domain)}">\n  <img src="${API_ORIGIN}/badge/${domain}.svg" alt="Agent readiness: ${grade} ${score}" />\n</a>`;
}
