/**
 * The font file of each type role; their faces are in src/styles/fonts.css.
 * A page preloads only the file its LCP element uses (the `lcpFont` prop of
 * the Default layout): the display face for headline pages, the numbers face
 * for result pages (the score numeral), the body face for text pages.
 */
export const FONT_FILES = {
  display: "/fonts/space-grotesk/space-grotesk-700-latin.woff2",
  body: "/fonts/geist/geist-latin-wght.woff2",
  num: "/fonts/geist-mono/geist-mono-latin-wght.woff2",
} as const;

export type FontRole = keyof typeof FONT_FILES;
