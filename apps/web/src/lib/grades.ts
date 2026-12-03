import type { Grade } from "./api";

/** A grade band for any 0 to 100 score, with the overall grade's thresholds (packages/scoring). */
export type Band = "a" | "b" | "c" | "d" | "f";

export function scoreBand(score: number): Band {
  if (score >= 90) return "a";
  if (score >= 75) return "b";
  if (score >= 60) return "c";
  if (score >= 40) return "d";
  return "f";
}

export function gradeBand(grade: Grade): Band {
  return grade.toLowerCase() as Band;
}

// Whole class names, so Tailwind finds them in this file.
/** Tint behind ink: chips and score pills. */
export const BAND_TONE: Record<Band, string> = {
  a: "tone-a",
  b: "tone-b",
  c: "tone-c",
  d: "tone-d",
  f: "tone-f",
};

/** Ink for a score shown as text. */
export const BAND_TEXT: Record<Band, string> = {
  a: "text-grade-a-ink",
  b: "text-grade-b-ink",
  c: "text-grade-c-ink",
  d: "text-grade-d-ink",
  f: "text-grade-f-ink",
};

/** Fill for bars and the meter. */
export const BAND_FILL: Record<Band, string> = {
  a: "bg-grade-a",
  b: "bg-grade-b",
  c: "bg-grade-c",
  d: "bg-grade-d",
  f: "bg-grade-f",
};

export const GRADE_LABEL: Record<Grade, string> = {
  A: "Excellent",
  B: "Good",
  C: "Fair",
  D: "Needs work",
  F: "Critical",
};
