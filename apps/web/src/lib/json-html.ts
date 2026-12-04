/**
 * Pretty-printed JSON as HTML with each token in a span for color: keys (k),
 * strings (s), numbers, booleans and null (n), and punctuation (p). Evidence
 * comes from the scanned store, so every piece of text is HTML-escaped.
 */
const TOKEN = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|([{}[\],])/g;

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
    const [token, string, colon, literal, number, punctuation] = match;
    if (string !== undefined) {
      html += colon
        ? `<span class="k">${escapeHtml(string)}</span><span class="p">${escapeHtml(colon)}</span>`
        : `<span class="s">${escapeHtml(string)}</span>`;
    } else if (literal !== undefined || number !== undefined) {
      html += `<span class="n">${escapeHtml(token)}</span>`;
    } else if (punctuation !== undefined) {
      html += `<span class="p">${escapeHtml(punctuation)}</span>`;
    } else {
      html += escapeHtml(token);
    }
    last = index + token.length;
  }
  return html + escapeHtml(json.slice(last));
}
