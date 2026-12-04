/**
 * Color keys (k), strings (s), numbers, booleans and null (n). Punctuation
 * inherits the code block's color without adding a DOM node per comma or
 * brace. Evidence comes from the store, so every piece of text is escaped.
 */
const TOKEN = /("(?:\\.|[^"\\])*")(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function jsonToHtml(value: unknown): string {
  const json = JSON.stringify(value, null, 2) ?? "";
  let html = "";
  let last = 0;
  for (const match of json.matchAll(TOKEN)) {
    const index = match.index ?? 0;
    html += escapeHtml(json.slice(last, index));
    const [token, string, colon] = match;
    if (string !== undefined) {
      html += colon
        ? `<span class="k">${escapeHtml(string)}</span>${escapeHtml(colon)}`
        : `<span class="s">${escapeHtml(string)}</span>`;
    } else {
      html += `<span class="n">${escapeHtml(token)}</span>`;
    }
    last = index + token.length;
  }
  return html + escapeHtml(json.slice(last));
}
