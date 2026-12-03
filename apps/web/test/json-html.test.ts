import { describe, expect, it } from "vitest";
import { jsonToHtml } from "../src/lib/json-html";

// The result page writes raw evidence, which comes from the scanned store,
// into the page as colored HTML (set:html).
describe("raw evidence as HTML", () => {
  it("escapes markup from the store and keeps every character of the JSON", () => {
    const evidence = { note: '<img src=x onerror="alert(1)">', count: -3.5, ok: false, none: null, list: ["a&b", 1e21] };
    const html = jsonToHtml(evidence);

    expect(html).not.toMatch(/<img/);
    expect(html).toContain('<span class="s">&quot;&lt;img src=x onerror=\\&quot;alert(1)\\&quot;&gt;&quot;</span>');

    const text = html
      .replace(/<[^>]+>/g, "")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, "&");
    expect(text).toBe(JSON.stringify(evidence, null, 2));
  });
});
