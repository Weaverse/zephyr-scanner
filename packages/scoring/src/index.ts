import type { CheckResult, CheckCategory, CheckSeverity } from "@agent-ready/checks";

const severityWeight: Record<CheckSeverity, number> = {
  critical: 3,
  important: 2,
  "nice-to-have": 1,
  info: 0,
};

export interface CategoryScore {
  category: CheckCategory;
  score: number;
  passed: number;
  /** Scored checks in this category. */
  total: number;
  /** Checks in this category the scanner couldn't evaluate. */
  unscored: number;
}

export interface ScanScore {
  overall: number;
  grade: "A" | "B" | "C" | "D" | "F";
  /** Categories with at least one scored check. */
  categories: CategoryScore[];
  passed: number;
  /** Scored checks. */
  total: number;
  /** Checks left out because the scanner couldn't evaluate them. */
  unscored: number;
  /** Less than half of the possible weight could be scored. */
  incomplete: boolean;
}

export function gradeFor(overall: number): ScanScore["grade"] {
  return overall >= 90 ? "A" : overall >= 75 ? "B" : overall >= 60 ? "C" : overall >= 40 ? "D" : "F";
}

/**
 * Severity-weighted average of the scored checks. Information-only checks
 * (severity `info`) and unscored results (rate limited, blocked, nothing to
 * test) are left out of the sums instead of counting as zero.
 */
export function scoreResults(allResults: CheckResult[]): ScanScore {
  const results = allResults.filter((r) => severityWeight[r.severity] > 0);
  let weightedSum = 0;
  let scoredWeight = 0;
  let possibleWeight = 0;
  const byCat = new Map<
    CheckCategory,
    { sum: number; weight: number; passed: number; total: number; unscored: number }
  >();

  for (const r of results) {
    const w = severityWeight[r.severity];
    possibleWeight += 100 * w;
    const cat = byCat.get(r.category) ?? { sum: 0, weight: 0, passed: 0, total: 0, unscored: 0 };
    byCat.set(r.category, cat);
    if (r.unscored) {
      cat.unscored += 1;
      continue;
    }
    weightedSum += r.score * w;
    scoredWeight += 100 * w;
    cat.sum += r.score * w;
    cat.weight += 100 * w;
    cat.total += 1;
    if (r.passed) cat.passed += 1;
  }

  const overall = scoredWeight === 0 ? 0 : Math.round((weightedSum / scoredWeight) * 100);
  const scored = results.filter((r) => !r.unscored);

  return {
    overall,
    grade: gradeFor(overall),
    passed: scored.filter((r) => r.passed).length,
    total: scored.length,
    unscored: results.length - scored.length,
    incomplete: scoredWeight * 2 < possibleWeight,
    categories: [...byCat.entries()]
      .filter(([, v]) => v.total > 0)
      .map(([category, v]) => ({
        category,
        score: Math.round((v.sum / v.weight) * 100),
        passed: v.passed,
        total: v.total,
        unscored: v.unscored,
      })),
  };
}

/** Whether checks of this severity count toward the score. */
export function hasWeight(severity: CheckSeverity): boolean {
  return severityWeight[severity] > 0;
}
