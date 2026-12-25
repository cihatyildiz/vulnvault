import { CVSS31, CVSS40 } from '@pandatix/js-cvss';
import type { Severity } from '@/db/schema/enums';
import { UserFacingError } from '@/lib/errors';
import { IMPACT_RATINGS, LIKELIHOODS } from '@/lib/validation/custom-fields';

/**
 * Rounding fix for CVSS v4.0.
 *
 * @pandatix/js-cvss 0.4.4 rounds the final v4.0 score with `(x * 10).toFixed() / 10`,
 * which turns a floating-point artefact such as 1.4499999999999993 into 1.4. The official
 * FIRST calculator (RedHatProductSecurity/cvss-v4-calculator, the code behind
 * first.org/cvss/calculator/4.0 and therefore behind every CNA score in NVD) adds an
 * epsilon of 1e-6 before rounding and gets 1.5. An exhaustive comparison of all 104,976
 * Base vectors found 450 that the library scored 0.1 too low — never across a severity
 * band, but a report must not print a number the client's own calculator disagrees with.
 *
 * The library has had no release since March 2024, so the correction is applied here.
 * `roundup` is declared private in the typings but is a plain static method at runtime,
 * and it is the only place the v4.0 path rounds. `tests/unit/cvss-scoring.test.ts` pins
 * the affected cases; v3.1 needs no correction (all 2,592 Base vectors match the spec).
 */
(CVSS40 as unknown as { roundup: (score: number) => number }).roundup = (score) =>
  Math.round((score + 1e-6) * 10) / 10;

/**
 * The single source of truth for severity ordering. `findings.severity_rank` is written
 * from here on every mutation; nothing orders by the enum, because Postgres enum order
 * follows declaration order and would silently change if the enum were ever extended.
 */
export const SEVERITY_RANK: Record<Severity, number> = {
  CRITICAL: 5,
  HIGH: 4,
  MEDIUM: 3,
  LOW: 2,
  INFORMATIONAL: 1,
};

const RANK_TO_SEVERITY = Object.fromEntries(
  Object.entries(SEVERITY_RANK).map(([severity, rank]) => [rank, severity as Severity]),
) as Record<number, Severity>;

export function rankFor(severity: Severity): number {
  return SEVERITY_RANK[severity];
}

export function severityForRank(rank: number): Severity {
  return RANK_TO_SEVERITY[rank] ?? 'INFORMATIONAL';
}

export type CvssVersion = '3.1' | '4.0';

export interface CvssResult {
  version: CvssVersion;
  vector: string;
  score: number;
  severity: Severity;
}

/** 'NONE' is the library's rating for 0.0; VulnVault models that as INFORMATIONAL. */
function ratingToSeverity(rating: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'NONE'): Severity {
  return rating === 'NONE' ? 'INFORMATIONAL' : rating;
}

/** Detects the version from the vector prefix so callers never have to pass it. */
export function detectCvssVersion(vector: string): CvssVersion | null {
  const trimmed = vector.trim();
  if (trimmed.startsWith('CVSS:3.1/')) return '3.1';
  if (trimmed.startsWith('CVSS:4.0/')) return '4.0';
  return null;
}

/**
 * Scores a CVSS vector. Returns null for anything unparseable rather than throwing —
 * the vector arrives from a free-text field and a typo must not 500 a save.
 */
export function scoreCvss(vector: string | null | undefined): CvssResult | null {
  if (!vector?.trim()) return null;
  const trimmed = vector.trim();
  const version = detectCvssVersion(trimmed);
  if (!version) return null;

  try {
    /**
     * The parsed vector is *not* re-serialized via the library's `Vector()`: in
     * @pandatix/js-cvss 0.4.4 that method throws "invalid CVSS v3.1 metric 0" on
     * vectors it scores correctly. Storing the assessor's input verbatim is also the
     * better behaviour — a report should quote the vector that was recorded.
     */
    if (version === '3.1') {
      const score = new CVSS31(trimmed).BaseScore();
      return { version, vector: trimmed, score, severity: ratingToSeverity(CVSS31.Rating(score)) };
    }
    const score = new CVSS40(trimmed).Score();
    return { version, vector: trimmed, score, severity: ratingToSeverity(CVSS40.Rating(score)) };
  } catch (error) {
    // Logged rather than silently swallowed: a scoring regression would otherwise show
    // up only as findings quietly losing their CVSS data.
    // The vector is an argument, not part of the format string, so a `%s` in it stays text.
    console.warn('[severity] could not score CVSS vector %s:', JSON.stringify(trimmed), error);
    return null;
  }
}

/**
 * 5x5 likelihood x impact matrix for threat-model findings, so their severity is
 * justified rather than hand-waved. Rows are likelihood (rare -> almost certain),
 * columns are impact (negligible -> severe).
 */
const THREAT_MATRIX: readonly (readonly Severity[])[] = [
  ['INFORMATIONAL', 'INFORMATIONAL', 'LOW', 'LOW', 'MEDIUM'],
  ['INFORMATIONAL', 'LOW', 'LOW', 'MEDIUM', 'MEDIUM'],
  ['LOW', 'LOW', 'MEDIUM', 'MEDIUM', 'HIGH'],
  ['LOW', 'MEDIUM', 'MEDIUM', 'HIGH', 'HIGH'],
  ['MEDIUM', 'MEDIUM', 'HIGH', 'HIGH', 'CRITICAL'],
] as const;

export type Likelihood = (typeof LIKELIHOODS)[number];
export type ImpactRating = (typeof IMPACT_RATINGS)[number];

export function threatModelSeverity(
  likelihood: Likelihood,
  impact: ImpactRating,
): Severity {
  const row = THREAT_MATRIX[LIKELIHOODS.indexOf(likelihood)];
  return row?.[IMPACT_RATINGS.indexOf(impact)] ?? 'MEDIUM';
}

export interface DerivedSeverityInput {
  /** What the assessor selected. */
  chosen: Severity;
  cvssVector?: string | null;
  threat?: { likelihood: Likelihood; impact: ImpactRating } | null;
  overrideReason?: string | null;
}

export interface DerivedSeverity {
  severity: Severity;
  severityRank: number;
  cvssVector: string | null;
  cvssScore: string | null;
  cvssVersion: string | null;
  severityOverridden: boolean;
  severityOverrideReason: string | null;
  /** What the evidence implies, when there is any. */
  derivedSeverity: Severity | null;
}

/**
 * Reconciles the assessor's choice with the evidence (CVSS vector or threat matrix).
 * Divergence is allowed but must be recorded, so a report reviewer can see that a
 * severity was deliberately adjusted and why.
 *
 * @throws When the choice diverges from the derived value without a reason.
 */
export function deriveSeverity(input: DerivedSeverityInput): DerivedSeverity {
  const cvss = scoreCvss(input.cvssVector);
  const derived =
    cvss?.severity ??
    (input.threat ? threatModelSeverity(input.threat.likelihood, input.threat.impact) : null);

  const diverges = derived !== null && derived !== input.chosen;
  const reason = input.overrideReason?.trim() ?? '';

  if (diverges && reason.length === 0) {
    throw new SeverityOverrideError(input.chosen, derived);
  }

  return {
    severity: input.chosen,
    severityRank: rankFor(input.chosen),
    cvssVector: cvss?.vector ?? null,
    // numeric columns round-trip as strings in pg to avoid float drift.
    cvssScore: cvss ? cvss.score.toFixed(1) : null,
    cvssVersion: cvss?.version ?? null,
    severityOverridden: diverges,
    severityOverrideReason: diverges ? reason : null,
    derivedSeverity: derived,
  };
}

export class SeverityOverrideError extends UserFacingError {
  constructor(
    readonly chosen: Severity,
    readonly derived: Severity,
  ) {
    super(
      `Severity ${chosen} differs from the derived ${derived}. Provide severityOverrideReason to record why.`,
      { field: 'severityOverrideReason' },
    );
    this.name = 'SeverityOverrideError';
  }
}

export const SEVERITY_ORDER: readonly Severity[] = [
  'CRITICAL',
  'HIGH',
  'MEDIUM',
  'LOW',
  'INFORMATIONAL',
];
