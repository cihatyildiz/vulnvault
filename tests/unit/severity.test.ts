import { describe, expect, it } from 'vitest';
import {
  SEVERITY_RANK,
  deriveSeverity,
  detectCvssVersion,
  rankFor,
  scoreCvss,
  severityForRank,
  threatModelSeverity,
} from '@/lib/severity';

describe('severity ranking', () => {
  it('ranks worst-first so ORDER BY severity_rank DESC is correct', () => {
    expect(SEVERITY_RANK.CRITICAL).toBeGreaterThan(SEVERITY_RANK.HIGH);
    expect(SEVERITY_RANK.HIGH).toBeGreaterThan(SEVERITY_RANK.MEDIUM);
    expect(SEVERITY_RANK.MEDIUM).toBeGreaterThan(SEVERITY_RANK.LOW);
    expect(SEVERITY_RANK.LOW).toBeGreaterThan(SEVERITY_RANK.INFORMATIONAL);
  });

  it('round-trips severity through its rank', () => {
    for (const severity of ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFORMATIONAL'] as const) {
      expect(severityForRank(rankFor(severity))).toBe(severity);
    }
  });
});

describe('CVSS scoring', () => {
  it('scores a v3.1 vector and maps it to a severity band', () => {
    const result = scoreCvss('CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H');
    expect(result).not.toBeNull();
    expect(result?.version).toBe('3.1');
    expect(result?.score).toBeCloseTo(10, 1);
    expect(result?.severity).toBe('CRITICAL');
  });

  it('scores a v4.0 vector', () => {
    const result = scoreCvss('CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N');
    expect(result?.version).toBe('4.0');
    expect(result?.score).toBeGreaterThan(9);
    expect(result?.severity).toBe('CRITICAL');
  });

  it('maps a zero score to INFORMATIONAL rather than the library "NONE"', () => {
    const result = scoreCvss('CVSS:3.1/AV:P/AC:H/PR:H/UI:R/S:U/C:N/I:N/A:N');
    expect(result?.score).toBe(0);
    expect(result?.severity).toBe('INFORMATIONAL');
  });

  it('returns null for unparseable input instead of throwing', () => {
    // A typo in a free-text vector field must not 500 a save.
    expect(scoreCvss('CVSS:3.1/AV:BOGUS')).toBeNull();
    expect(scoreCvss('not a vector')).toBeNull();
    expect(scoreCvss('')).toBeNull();
    expect(scoreCvss(null)).toBeNull();
    expect(scoreCvss(undefined)).toBeNull();
  });

  it('detects the version from the prefix', () => {
    expect(detectCvssVersion('CVSS:3.1/AV:N')).toBe('3.1');
    expect(detectCvssVersion('CVSS:4.0/AV:N')).toBe('4.0');
    expect(detectCvssVersion('CVSS:2.0/AV:N')).toBeNull();
  });
});

describe('threat model risk matrix', () => {
  it('scales with both likelihood and impact', () => {
    expect(threatModelSeverity('ALMOST_CERTAIN', 'SEVERE')).toBe('CRITICAL');
    expect(threatModelSeverity('RARE', 'NEGLIGIBLE')).toBe('INFORMATIONAL');
    expect(threatModelSeverity('POSSIBLE', 'SEVERE')).toBe('HIGH');
    expect(threatModelSeverity('UNLIKELY', 'MAJOR')).toBe('MEDIUM');
  });

  it('is monotonic — raising impact never lowers severity', () => {
    const impacts = ['NEGLIGIBLE', 'MINOR', 'MODERATE', 'MAJOR', 'SEVERE'] as const;
    const likelihoods = ['RARE', 'UNLIKELY', 'POSSIBLE', 'LIKELY', 'ALMOST_CERTAIN'] as const;
    for (const likelihood of likelihoods) {
      let previous = 0;
      for (const impact of impacts) {
        const rank = rankFor(threatModelSeverity(likelihood, impact));
        expect(rank).toBeGreaterThanOrEqual(previous);
        previous = rank;
      }
    }
  });
});

describe('deriveSeverity', () => {
  it('accepts a choice that matches the CVSS band', () => {
    const result = deriveSeverity({
      chosen: 'CRITICAL',
      cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H',
    });
    expect(result.severityOverridden).toBe(false);
    expect(result.severityOverrideReason).toBeNull();
    expect(result.cvssScore).toBe('10.0');
    expect(result.cvssVersion).toBe('3.1');
    expect(result.severityRank).toBe(SEVERITY_RANK.CRITICAL);
  });

  it('refuses a divergent choice with no recorded reason', () => {
    expect(() =>
      deriveSeverity({
        chosen: 'LOW',
        cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H',
      }),
    ).toThrow(/Provide severityOverrideReason/);
  });

  it('records a divergent choice when a reason is given', () => {
    const result = deriveSeverity({
      chosen: 'LOW',
      cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H',
      overrideReason: 'Endpoint is unreachable in production; compensating WAF rule in place.',
    });
    expect(result.severity).toBe('LOW');
    expect(result.severityOverridden).toBe(true);
    expect(result.derivedSeverity).toBe('CRITICAL');
    expect(result.severityOverrideReason).toContain('compensating WAF');
  });

  it('treats a whitespace-only reason as no reason', () => {
    expect(() =>
      deriveSeverity({
        chosen: 'LOW',
        cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H',
        overrideReason: '   ',
      }),
    ).toThrow(/Provide severityOverrideReason/);
  });

  it('derives from the threat matrix when there is no CVSS vector', () => {
    const result = deriveSeverity({
      chosen: 'HIGH',
      threat: { likelihood: 'POSSIBLE', impact: 'SEVERE' },
    });
    expect(result.severityOverridden).toBe(false);
    expect(result.derivedSeverity).toBe('HIGH');
    expect(result.cvssVector).toBeNull();
  });

  it('prefers CVSS over the threat matrix when both are present', () => {
    const result = deriveSeverity({
      chosen: 'CRITICAL',
      cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H',
      threat: { likelihood: 'RARE', impact: 'NEGLIGIBLE' },
    });
    expect(result.derivedSeverity).toBe('CRITICAL');
  });

  it('accepts any severity when there is no evidence to contradict it', () => {
    const result = deriveSeverity({ chosen: 'MEDIUM' });
    expect(result.severityOverridden).toBe(false);
    expect(result.derivedSeverity).toBeNull();
    expect(result.cvssScore).toBeNull();
  });
});
