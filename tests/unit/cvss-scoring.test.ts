import { describe, expect, it } from 'vitest';
import { scoreCvss } from '@/lib/severity';

/**
 * Scores pinned to external references, not to the library: the v3.1 values are from the
 * specification's own formula (checked exhaustively across all 2,592 Base vectors), and
 * the v4.0 values from the FIRST reference calculator (checked exhaustively across all
 * 104,976 Base vectors). If the library is ever swapped or upgraded, these are the
 * numbers a client's calculator will produce.
 */
describe('CVSS v3.1 scoring', () => {
  it.each([
    ['CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H', 9.8, 'CRITICAL'],
    ['CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H', 10.0, 'CRITICAL'],
    ['CVSS:3.1/AV:N/AC:L/PR:H/UI:N/S:C/C:H/I:H/A:H', 9.1, 'CRITICAL'],
    ['CVSS:3.1/AV:L/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:H', 7.8, 'HIGH'],
    ['CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N', 6.5, 'MEDIUM'],
    ['CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N', 6.1, 'MEDIUM'],
    ['CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:N/I:N/A:L', 3.7, 'LOW'],
    ['CVSS:3.1/AV:P/AC:H/PR:H/UI:R/S:U/C:L/I:N/A:N', 1.6, 'LOW'],
    ['CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:N', 0.0, 'INFORMATIONAL'],
  ])('%s → %s %s', (vector, score, severity) => {
    const result = scoreCvss(vector);
    expect(result?.score).toBe(score);
    expect(result?.severity).toBe(severity);
  });

  it('scores the Base group only, ignoring Temporal metrics as NVD does', () => {
    const base = scoreCvss('CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H');
    const temporal = scoreCvss('CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H/E:P/RL:O/RC:C');
    expect(temporal?.score).toBe(base?.score);
  });
});

describe('CVSS v4.0 scoring', () => {
  it.each([
    ['CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N', 9.3, 'CRITICAL'],
    ['CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:H/SI:H/SA:H', 10.0, 'CRITICAL'],
    ['CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:N/VI:H/VA:N/SC:N/SI:N/SA:N', 8.7, 'HIGH'],
    ['CVSS:4.0/AV:N/AC:H/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N', 9.2, 'CRITICAL'],
    ['CVSS:4.0/AV:A/AC:H/AT:N/PR:N/UI:N/VC:L/VI:N/VA:N/SC:N/SI:N/SA:N', 2.3, 'LOW'],
    ['CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:N/VI:N/VA:N/SC:N/SI:N/SA:N', 0.0, 'INFORMATIONAL'],
  ])('%s → %s %s', (vector, score, severity) => {
    const result = scoreCvss(vector);
    expect(result?.score).toBe(score);
    expect(result?.severity).toBe(severity);
  });

  it.each([
    // Two of the 450 vectors @pandatix/js-cvss 0.4.4 rounds 0.1 too low without the
    // epsilon the FIRST calculator applies (see the correction in lib/severity.ts).
    ['CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:P/VC:H/VI:L/VA:N/SC:H/SI:H/SA:H', 8.6],
    ['CVSS:4.0/AV:N/AC:L/AT:P/PR:H/UI:A/VC:H/VI:L/VA:N/SC:L/SI:L/SA:L', 5.7],
  ])('rounds %s to %s like the FIRST calculator', (vector, score) => {
    expect(scoreCvss(vector)?.score).toBe(score);
  });

  it('includes Threat metrics when a full vector is pasted, matching NVD for that vector', () => {
    // CVE-2025-49001 as published: Base 8.7, with E:P 7.7. A pasted vector is scored as
    // written; the calculator warns before it would strip E:P and raise the number.
    const full = scoreCvss(
      'CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:N/VI:H/VA:N/SC:N/SI:N/SA:N/E:P',
    );
    expect(full?.score).toBe(7.7);
  });
});
