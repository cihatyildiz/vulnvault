import type { CvssVersion } from '@/lib/severity';

/**
 * Base-metric definitions for the guided CVSS calculator.
 *
 * Each metric carries both its specification wording and a plain-language question with
 * plain-language answers, so the calculator can ask "Where does the attacker need to
 * be?" instead of showing `AV: [N] [A] [L] [P]`. Questions and vector codes live in the
 * same table on purpose — two sources of truth would drift, and the answer *is* the
 * metric value.
 *
 * Only the Base group is modelled: it is what `lib/severity.ts` scores and what a report
 * quotes. Temporal and Environmental metrics would move the number without changing what
 * was found.
 *
 * The metric order here *is* the canonical vector order — `buildVector` relies on it.
 */
export interface CvssMetricOption {
  code: string;
  /** Specification wording, e.g. "Network". Shown as a secondary label. */
  label: string;
  /** The answer as an assessor would say it. This is what the user actually reads. */
  plain: string;
  hint?: string;
}

export interface CvssMetric {
  code: string;
  label: string;
  group: 'Exploitability' | 'Scope' | 'Impact';
  question: string;
  options: CvssMetricOption[];
}

const ATTACK_VECTOR: CvssMetricOption[] = [
  { code: 'N', label: 'Network', plain: 'Anywhere on the internet' },
  { code: 'A', label: 'Adjacent', plain: 'On the same local or corporate network' },
  {
    code: 'L',
    label: 'Local',
    plain: 'Already logged in to the machine',
    hint: 'Also the right answer when a user has to open a malicious file — pair it with "a user must click or open something".',
  },
  { code: 'P', label: 'Physical', plain: 'Physically touching the device' },
];

const PRIVILEGES: CvssMetricOption[] = [
  { code: 'N', label: 'None', plain: 'No account at all' },
  { code: 'L', label: 'Low', plain: 'Any ordinary user account' },
  { code: 'H', label: 'High', plain: 'An administrator or equivalent account' },
];

/** Impact wording differs per dimension, so each one gets its own phrasing. */
function impact(high: string, low: string, none = 'No'): CvssMetricOption[] {
  return [
    { code: 'H', label: 'High', plain: high },
    { code: 'L', label: 'Low', plain: low },
    { code: 'N', label: 'None', plain: none },
  ];
}

const READ = impact(
  'Yes — everything, or the most sensitive data',
  'Some data, or they cannot choose what',
);
const WRITE = impact(
  'Yes — anything, or something critical',
  'Some data, with limited control',
);
const AVAILABILITY = impact(
  'Yes — fully, or for as long as they like',
  'Partly, or only briefly',
);

export const CVSS_31_METRICS: CvssMetric[] = [
  {
    code: 'AV',
    label: 'Attack vector',
    group: 'Exploitability',
    question: 'Where does the attacker need to be?',
    options: ATTACK_VECTOR,
  },
  {
    code: 'AC',
    label: 'Attack complexity',
    group: 'Exploitability',
    question: 'How reliably does the attack work?',
    options: [
      { code: 'L', label: 'Low', plain: 'Every time — no special conditions' },
      {
        code: 'H',
        label: 'High',
        plain: 'Only in specific conditions the attacker cannot control',
      },
    ],
  },
  {
    code: 'PR',
    label: 'Privileges required',
    group: 'Exploitability',
    question: 'What access does the attacker need before starting?',
    options: PRIVILEGES,
  },
  {
    code: 'UI',
    label: 'User interaction',
    group: 'Exploitability',
    question: 'Does someone else have to do something for it to work?',
    options: [
      { code: 'N', label: 'None', plain: 'No — the attacker acts alone' },
      { code: 'R', label: 'Required', plain: 'Yes — a user must click or open something' },
    ],
  },
  {
    code: 'S',
    label: 'Scope',
    group: 'Scope',
    question: 'Does the damage stay inside the affected system?',
    options: [
      { code: 'U', label: 'Unchanged', plain: 'Yes — only this system is affected' },
      {
        code: 'C',
        label: 'Changed',
        plain: 'No — it reaches other systems, accounts or data',
        hint: 'Choose this for sandbox escapes, or when one tenant can reach another.',
      },
    ],
  },
  {
    code: 'C',
    label: 'Confidentiality',
    group: 'Impact',
    question: 'Can the attacker read data they should not?',
    options: READ,
  },
  {
    code: 'I',
    label: 'Integrity',
    group: 'Impact',
    question: 'Can the attacker change or delete data?',
    options: WRITE,
  },
  {
    code: 'A',
    label: 'Availability',
    group: 'Impact',
    question: 'Can the attacker make the system unavailable?',
    options: AVAILABILITY,
  },
];

export const CVSS_40_METRICS: CvssMetric[] = [
  {
    code: 'AV',
    label: 'Attack vector',
    group: 'Exploitability',
    question: 'Where does the attacker need to be?',
    options: ATTACK_VECTOR,
  },
  {
    code: 'AC',
    label: 'Attack complexity',
    group: 'Exploitability',
    question: 'Does the attacker have to defeat a security measure?',
    options: [
      { code: 'L', label: 'Low', plain: 'No — nothing stands in the way' },
      { code: 'H', label: 'High', plain: 'Yes — a mitigation must be evaded or broken' },
    ],
  },
  {
    code: 'AT',
    label: 'Attack requirements',
    group: 'Exploitability',
    question: 'Does the attack depend on conditions outside the attacker’s control?',
    options: [
      { code: 'N', label: 'None', plain: 'No — it works on demand' },
      {
        code: 'P',
        label: 'Present',
        plain: 'Yes — it needs a race, a specific configuration, or luck',
      },
    ],
  },
  {
    code: 'PR',
    label: 'Privileges required',
    group: 'Exploitability',
    question: 'What access does the attacker need before starting?',
    options: PRIVILEGES,
  },
  {
    code: 'UI',
    label: 'User interaction',
    group: 'Exploitability',
    question: 'Does someone else have to do something for it to work?',
    options: [
      { code: 'N', label: 'None', plain: 'No — the attacker acts alone' },
      { code: 'P', label: 'Passive', plain: 'They only have to use the system normally' },
      { code: 'A', label: 'Active', plain: 'They must take a specific action, like clicking a link' },
    ],
  },
  {
    code: 'VC',
    label: 'Confidentiality (this system)',
    group: 'Impact',
    question: 'Can the attacker read data on the affected system?',
    options: READ,
  },
  {
    code: 'VI',
    label: 'Integrity (this system)',
    group: 'Impact',
    question: 'Can the attacker change or delete data on the affected system?',
    options: WRITE,
  },
  {
    code: 'VA',
    label: 'Availability (this system)',
    group: 'Impact',
    question: 'Can the attacker take the affected system offline?',
    options: AVAILABILITY,
  },
  {
    code: 'SC',
    label: 'Confidentiality (other systems)',
    group: 'Impact',
    question: 'Can the attacker read data on other connected systems?',
    options: READ,
  },
  {
    code: 'SI',
    label: 'Integrity (other systems)',
    group: 'Impact',
    question: 'Can the attacker change data on other connected systems?',
    options: WRITE,
  },
  {
    code: 'SA',
    label: 'Availability (other systems)',
    group: 'Impact',
    question: 'Can the attacker take other connected systems offline?',
    options: AVAILABILITY,
  },
];

export function metricsFor(version: CvssVersion): CvssMetric[] {
  return version === '3.1' ? CVSS_31_METRICS : CVSS_40_METRICS;
}

/** Lowest-impact valid selection — used for the provisional score before every answer. */
export function defaultSelection(version: CvssVersion): Record<string, string> {
  const base: Record<string, string> = {};
  for (const metric of metricsFor(version)) {
    // Impact starts at None so an unfinished calculation reads 0.0 rather than implying
    // a severity nobody chose.
    base[metric.code] = metric.group === 'Impact' ? 'N' : (metric.options[0]?.code ?? 'N');
  }
  if (version === '3.1') base.S = 'U';
  return base;
}

/**
 * Assembles a canonical vector. Metric order follows the specification, which matters:
 * the scoring library and every other CVSS tool expect it.
 */
export function buildVector(version: CvssVersion, selection: Record<string, string>): string {
  const parts = metricsFor(version).map(
    (metric) => `${metric.code}:${selection[metric.code] ?? metric.options[0]?.code ?? 'N'}`,
  );
  return `CVSS:${version}/${parts.join('/')}`;
}

export interface ParsedVector {
  version: CvssVersion;
  selection: Record<string, string>;
  /**
   * Segments of the stored vector the calculator does not model — Temporal, Threat,
   * Environmental or Supplemental metrics, or an illegal value. Applying the calculator's
   * result replaces the stored vector and so drops these, which changes the score; the
   * dialog says so before the assessor confirms.
   */
  dropped: string[];
}

/**
 * Reads an existing vector back into a selection so the calculator opens where the
 * finding already is rather than discarding the assessor's work.
 *
 * Unknown or illegal metrics are reported in `dropped` rather than thrown on — the stored
 * value comes from a free-text field and may contain anything.
 */
export function parseVector(vector: string | null | undefined): ParsedVector | null {
  if (!vector?.trim()) return null;
  const trimmed = vector.trim();
  const version: CvssVersion | null = trimmed.startsWith('CVSS:3.1/')
    ? '3.1'
    : trimmed.startsWith('CVSS:4.0/')
      ? '4.0'
      : null;
  if (!version) return null;

  const valid = new Map(metricsFor(version).map((metric) => [metric.code, metric]));
  const selection = defaultSelection(version);
  const dropped: string[] = [];

  for (const segment of trimmed.split('/').slice(1)) {
    const [code, value] = segment.split(':');
    if (!code || !value) continue;
    const metric = valid.get(code);
    // `X` (Not Defined) carries no information, so losing it is not worth a warning.
    if (!metric) {
      if (value !== 'X') dropped.push(segment);
      continue;
    }
    if (!metric.options.some((option) => option.code === value)) {
      dropped.push(segment);
      continue;
    }
    selection[code] = value;
  }

  return { version, selection, dropped };
}

/** Reads back the chosen answer's plain wording, for the review step and the trail. */
export function plainAnswer(metric: CvssMetric, code: string | undefined): string | null {
  return metric.options.find((option) => option.code === code)?.plain ?? null;
}
