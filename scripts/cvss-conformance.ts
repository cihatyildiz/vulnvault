/**
 * Exhaustive CVSS conformance check for the app's scorer (`scoreCvss`).
 *
 *   npm run cvss:conformance
 *
 * v3.1: every one of the 2,592 Base vectors against a direct transcription of the
 * specification formula (section 7.1 and the floating-point-safe Roundup of appendix A).
 *
 * v4.0: every one of the 104,976 Base vectors against the FIRST/Red Hat reference
 * implementation — the code behind first.org/cvss/calculator/4.0, and so behind every
 * CNA-supplied v4.0 score in NVD. The file is fetched from a pinned commit and its SHA-256
 * is verified before it is loaded; this is the only place the project executes fetched
 * code, and it is a development check, never part of the application.
 *
 * Run this after any change to `lib/severity.ts` or to `@pandatix/js-cvss`. It found the
 * 450-vector rounding defect the severity module now corrects.
 */
import { createHash } from 'node:crypto';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { scoreCvss } from '@/lib/severity';

const REFERENCE = {
  repository: 'RedHatProductSecurity/cvss-v4-calculator',
  commit: 'd1eafe06859e6610600f772ed98502bc1cd63526',
  file: 'cvss40.js',
  sha256: '6625cc93aae9f01bc9990e4b36f4b133995b32072da90bb7be369d93db9173aa',
};

function band(score: number): string {
  if (score === 0) return 'INFORMATIONAL';
  if (score < 4) return 'LOW';
  if (score < 7) return 'MEDIUM';
  if (score < 9) return 'HIGH';
  return 'CRITICAL';
}

/* ---------------------------------- v3.1 ---------------------------------- */

const AV = { N: 0.85, A: 0.62, L: 0.55, P: 0.2 } as const;
const AC = { L: 0.77, H: 0.44 } as const;
const PR_UNCHANGED = { N: 0.85, L: 0.62, H: 0.27 } as const;
const PR_CHANGED = { N: 0.85, L: 0.68, H: 0.5 } as const;
const UI = { N: 0.85, R: 0.62 } as const;
const CIA = { H: 0.56, L: 0.22, N: 0 } as const;

const keys = <T extends object>(table: T) => Object.keys(table) as (keyof T)[];

function roundup31(input: number): number {
  const int = Math.round(input * 100000);
  if (int % 10000 === 0) return int / 100000;
  return (Math.floor(int / 10000) + 1) / 10;
}

function spec31(
  av: keyof typeof AV,
  ac: keyof typeof AC,
  pr: keyof typeof PR_UNCHANGED,
  ui: keyof typeof UI,
  scope: 'U' | 'C',
  c: keyof typeof CIA,
  i: keyof typeof CIA,
  a: keyof typeof CIA,
): number {
  const iss = 1 - (1 - CIA[c]) * (1 - CIA[i]) * (1 - CIA[a]);
  const impact = scope === 'U' ? 6.42 * iss : 7.52 * (iss - 0.029) - 3.25 * (iss - 0.02) ** 15;
  const privileges = scope === 'U' ? PR_UNCHANGED[pr] : PR_CHANGED[pr];
  const exploitability = 8.22 * AV[av] * AC[ac] * privileges * UI[ui];
  if (impact <= 0) return 0;
  return scope === 'U'
    ? roundup31(Math.min(impact + exploitability, 10))
    : roundup31(Math.min(1.08 * (impact + exploitability), 10));
}

function sweep31(): string[] {
  const mismatches: string[] = [];
  let checked = 0;
  for (const av of keys(AV))
    for (const ac of keys(AC))
      for (const pr of keys(PR_UNCHANGED))
        for (const ui of keys(UI))
          for (const scope of ['U', 'C'] as const)
            for (const c of keys(CIA))
              for (const i of keys(CIA))
                for (const a of keys(CIA)) {
                  const vector = `CVSS:3.1/AV:${av}/AC:${ac}/PR:${pr}/UI:${ui}/S:${scope}/C:${c}/I:${i}/A:${a}`;
                  const expected = spec31(av, ac, pr, ui, scope, c, i, a);
                  const ours = scoreCvss(vector);
                  checked += 1;
                  if (!ours) mismatches.push(`${vector}: unscorable`);
                  else if (ours.score.toFixed(1) !== expected.toFixed(1) || ours.severity !== band(expected)) {
                    mismatches.push(`${vector}: spec ${expected.toFixed(1)} ${band(expected)}, ours ${ours.score.toFixed(1)} ${ours.severity}`);
                  }
                }
  console.log(`v3.1  ${checked} Base vectors against the specification formula: ${mismatches.length} mismatches`);
  return mismatches;
}

/* ---------------------------------- v4.0 ---------------------------------- */

interface ReferenceModule {
  CVSS40: new (vector: string) => { score: number };
}

async function loadReference(): Promise<ReferenceModule> {
  const url = `https://raw.githubusercontent.com/${REFERENCE.repository}/${REFERENCE.commit}/${REFERENCE.file}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not fetch the reference implementation: HTTP ${response.status}`);
  const source = await response.text();
  const digest = createHash('sha256').update(source).digest('hex');
  if (digest !== REFERENCE.sha256) {
    throw new Error(`Reference implementation hash mismatch: expected ${REFERENCE.sha256}, got ${digest}`);
  }
  const dir = await mkdtemp(path.join(tmpdir(), 'vulnvault-cvss-'));
  const file = path.join(dir, REFERENCE.file);
  await writeFile(file, source);
  return createRequire(import.meta.url)(file) as ReferenceModule;
}

async function sweep40(): Promise<string[]> {
  const { CVSS40: Reference } = await loadReference();
  const mismatches: string[] = [];
  let checked = 0;
  const impact = ['H', 'L', 'N'];
  for (const av of ['N', 'A', 'L', 'P'])
    for (const ac of ['L', 'H'])
      for (const at of ['N', 'P'])
        for (const pr of ['N', 'L', 'H'])
          for (const ui of ['N', 'P', 'A'])
            for (const vc of impact)
              for (const vi of impact)
                for (const va of impact)
                  for (const sc of impact)
                    for (const si of impact)
                      for (const sa of impact) {
                        const vector = `CVSS:4.0/AV:${av}/AC:${ac}/AT:${at}/PR:${pr}/UI:${ui}/VC:${vc}/VI:${vi}/VA:${va}/SC:${sc}/SI:${si}/SA:${sa}`;
                        const expected = new Reference(vector).score;
                        const ours = scoreCvss(vector);
                        checked += 1;
                        if (!ours) mismatches.push(`${vector}: unscorable`);
                        else if (ours.score.toFixed(1) !== expected.toFixed(1) || ours.severity !== band(expected)) {
                          mismatches.push(`${vector}: reference ${expected.toFixed(1)} ${band(expected)}, ours ${ours.score.toFixed(1)} ${ours.severity}`);
                        }
                      }
  console.log(`v4.0  ${checked} Base vectors against the FIRST reference (${REFERENCE.commit.slice(0, 12)}): ${mismatches.length} mismatches`);
  return mismatches;
}

async function main() {
  const mismatches = [...sweep31(), ...(await sweep40())];
  for (const line of mismatches.slice(0, 25)) console.log(`  ${line}`);
  if (mismatches.length > 25) console.log(`  … and ${mismatches.length - 25} more`);
  if (mismatches.length > 0) {
    console.error('\nThe scorer disagrees with the reference. Do not ship a report with these numbers.');
    process.exitCode = 1;
  } else {
    console.log('\nEvery Base vector scores identically to the reference.');
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
