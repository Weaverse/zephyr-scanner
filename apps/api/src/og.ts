import type { Grade } from "@agent-ready/badge";
import { gradeFor } from "@agent-ready/scoring";
import { OG_FONTS } from "./og-fonts.js";

const INK = "#122643";
const INK_SOFT = "#163765";
const PRIMARY = "#2b4d7d";
const MUTED = "#3f6f8d";
const TRACK = "#f1ebdf";
const BANDS: Record<Grade, { fill: string; tint: string; ink: string }> = {
  A: { fill: "#296c97", tint: "#e5edf3", ink: "#296c97" },
  B: { fill: "#5586a4", tint: "#e7eef2", ink: "#3f6f8d" },
  C: { fill: "#9b803b", tint: "#efebe0", ink: "#80651d" },
  D: { fill: "#ba5b3f", tint: "#f7ebe8", ink: "#ac4e33" },
  F: { fill: "#782a38", tint: "#f2eaeb", ink: "#782a38" },
};

const CATEGORY_LABELS = new Map([
  ["commerce", "Commerce"],
  ["product-data", "Product Data"],
  ["checkout", "Checkout"],
  ["discoverability", "Discoverability"],
  ["content", "Content"],
]);
const CATEGORY_ORDER = [...CATEGORY_LABELS.keys()];

export interface OgInput {
  domain: string;
  score: number;
  grade: Grade;
  scannedAt: string;
  categories?: Array<{ category: string; score: number }>;
}

export interface LeaderboardOgEntry {
  rank: number;
  domain: string;
  score: number;
  grade: Grade;
}

type Face = keyof typeof OG_FONTS;

function escapeXml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function text(
  value: string | number,
  face: Face,
  size: number,
  x: number,
  y: number,
  fill = INK,
  anchor: "start" | "middle" | "end" = "start",
  spacing = 0,
): string {
  let { family, weight } = OG_FONTS[face];
  return `<text x="${x}" y="${y}" font-family="${family}" font-weight="${weight}" font-size="${size}" fill="${fill}" text-anchor="${anchor}" letter-spacing="${spacing}">${escapeXml(String(value))}</text>`;
}

// Advances per 1000 em units from the bundled TTFs, rounded conservatively
// over DNS character pairs (positive kerning included). IDNs arrive as ASCII
// punycode. Using real advances keeps wide and narrow hosts of equal length
// from being cut at the same point. Geist Mono has a fixed 0.6 em advance.
const HOST_GLYPHS = "abcdefghijklmnopqrstuvwxyz0123456789.-…";
const HOST_ADVANCES = {
  display: [
    578, 638, 586, 638, 577, 436, 638, 616, 266, 268, 564, 266, 854, 616, 612, 638, 638, 396, 524,
    456, 616, 548, 784, 592, 616, 518, 648, 452, 594, 608, 636, 600, 618, 554, 600, 618, 298, 432,
    798,
  ],
  body: [
    571, 599, 550, 601, 565, 395, 596, 581, 250, 266, 590, 287, 877, 581, 577, 599, 597, 379, 524,
    417, 577, 536, 819, 585, 537, 537, 673, 384, 619, 613, 615, 626, 593, 544, 604, 603, 211, 429,
    581,
  ],
};

function fittedLine(
  value: string,
  face: "display" | "body" | "number",
  x: number,
  y: number,
  width: number,
  maxSize: number,
  minSize: number,
): string {
  function advance(c: string) {
    return face === "number" ? 0.6 : (HOST_ADVANCES[face][HOST_GLYPHS.indexOf(c)] ?? 1000) / 1000;
  }
  let em = Array.from(value).reduce((sum, c) => sum + advance(c), 0);
  let size = Math.max(minSize, Math.min(maxSize, Math.floor(width / em)));
  let label = value;
  if (em * size > width) {
    // Keep both the start and the suffix instead of losing the whole TLD.
    let left = 0,
      right = value.length,
      room = width / size - advance("…");
    while (left < right) {
      let fromStart = left <= value.length - right;
      let next = advance(value[fromStart ? left : right - 1]!);
      if (room < next) break;
      room -= next;
      if (fromStart) left++;
      else right--;
    }
    label = `${value.slice(0, left)}…${value.slice(right)}`;
  }
  let node = text(
    label,
    face,
    size,
    x,
    y,
    face === "number" ? PRIMARY : INK,
    "start",
    face === "display" ? -0.02 * size : 0,
  );
  return label === value ? node : `<g><title>${escapeXml(value)}</title>${node}</g>`;
}

const HEADER = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <radialGradient id="l1" cx="0.15" cy="0.1" r="0.6"><stop offset="0" stop-color="#fff" stop-opacity="0.35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
    <radialGradient id="l2" cx="0.9" cy="0.3" r="0.5"><stop offset="0" stop-color="#fff" stop-opacity="0.22"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
    <filter id="sh" x="-10%" y="-10%" width="120%" height="130%"><feDropShadow dx="0" dy="10" stdDeviation="14" flood-color="#0b2d5a" flood-opacity="0.16"/></filter>
  </defs>
  <rect width="1200" height="630" fill="#85ced1"/><rect width="1200" height="630" fill="url(#l1)"/><rect width="1200" height="630" fill="url(#l2)"/>
  <g transform="translate(64 48) scale(1.75)"><rect width="32" height="32" rx="8" fill="#fff"/><circle cx="16" cy="16" r="9.5" fill="none" stroke="${PRIMARY}" stroke-width="2.4"/><path d="M11.4 16.4l3.1 3.1 6.1-6.7" fill="none" stroke="${PRIMARY}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="22.7" cy="9.3" r="3.1" fill="#85ced1" stroke="#fff" stroke-width="1.7"/></g>
  ${text("Agent Ready", "display", 30, 132, 87, INK, "start", -0.3)}`;

function footer(url: string): string {
  return `<path d="M0 562 C150 536 300 536 450 558 S750 586 900 566 S1100 540 1200 554 L1200 630 L0 630Z" fill="#f8f4ed"/>
    <path d="M0 562 C150 536 300 536 450 558 S750 586 900 566 S1100 540 1200 554" fill="none" stroke="#fff" stroke-width="2" opacity="0.7"/>
    ${fittedLine(url, "number", 64, 606, 850, 20, 16)}
    ${text("powered by weaverse.io", "body", 18, 1136, 606, MUTED, "end")}
  </svg>`;
}

export function renderOgSvg({ domain, score, grade, scannedAt, categories = [] }: OgInput): string {
  let scannedDate = new Date(scannedAt).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  let bars = [...categories]
    .sort((a, b) => CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category))
    .map(({ category, score: value }, i) => {
      let y = 300 + i * 44;
      let band = BANDS[gradeFor(value)];
      return `${text(CATEGORY_LABELS.get(category) ?? category, "label", 20, 456, y)}
        ${text(value, "number", 20, 1100, y, band.ink, "end")}
        <rect x="456" y="${y + 10}" width="644" height="10" rx="5" fill="${TRACK}"/>
        <rect x="456" y="${y + 10}" width="${((644 * value) / 100).toFixed(1)}" height="10" rx="5" fill="${band.fill}"/>`;
    })
    .join("\n");
  return `${HEADER}
    ${text("Agent readiness scan", "body", 20, 1136, 85, INK_SOFT, "end")}
    ${fittedLine(domain, "display", 64, 182, 1072, 52, 20)}
    ${text(`Scanned ${scannedDate}`, "body", 21, 64, 222, INK_SOFT)}
    <rect x="64" y="252" width="1072" height="270" rx="28" fill="#fff" filter="url(#sh)"/>
    <line x1="420" y1="276" x2="420" y2="498" stroke="#b4c7c1" stroke-width="1.5"/>
    ${text(score, "number", 150, 100, 430, INK, "start", -6)}
    <rect x="100" y="452" width="78" height="44" rx="22" fill="${BANDS[grade].tint}"/>
    ${text(grade, "display", 28, 139, 484, BANDS[grade].ink, "middle")}
    ${bars}
    ${footer(`isyourstoreagentready.com/scan/${domain}`)}`;
}

export function renderLeaderboardOgSvg(entries: LeaderboardOgEntry[]): string {
  let rows = entries
    .slice(0, 8)
    .map(({ rank, domain, grade, score }, i) => {
      let y = 268 + i * 34;
      let rankBand = [BANDS.A, BANDS.B, BANDS.C][rank - 1];
      return `${i ? `<line x1="88" y1="${y - 22}" x2="1112" y2="${y - 22}" stroke="${TRACK}" stroke-width="1.5"/>` : ""}
      <circle cx="104" cy="${y - 7}" r="13" fill="${rankBand?.tint ?? "#f2ece2"}"/>
      ${text(rank, "number", 16, 104, y - 1, rankBand?.ink ?? INK, "middle")}
      ${fittedLine(domain, "body", 136, y, 880, 21, 16)}
      <circle cx="1046" cy="${y - 7}" r="13" fill="${BANDS[grade].tint}"/>
      ${text(grade, "display", 16, 1046, y - 1, BANDS[grade].ink, "middle")}
      ${text(score, "number", 21, 1110, y, INK, "end")}`;
    })
    .join("\n");
  return `${HEADER}
    ${text("Agent-readiness leaderboard", "display", 50, 64, 176, INK, "start", -1)}
    ${text("How ready are top commerce stores for AI agents?", "body", 22, 64, 214, INK_SOFT)}
    <rect x="64" y="238" width="1072" height="294" rx="24" fill="#fff" filter="url(#sh)"/>
    ${rows}
    ${footer("isyourstoreagentready.com/leaderboard")}`;
}
