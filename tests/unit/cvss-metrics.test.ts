import { describe, expect, it } from 'vitest';
import { scoreCvss } from '@/lib/severity';
import {
  buildVector,
  defaultSelection,
  metricsFor,
  parseVector,
} from '@/lib/validation/cvss-metrics';

const VERSIONS = ['3.1', '4.0'] as const;

describe('cvss metric tables', () => {
  it.each(VERSIONS)('every metric in v%s has a unique code and options', (version) => {
    const metrics = metricsFor(version);
    expect(metrics.length).toBeGreaterThan(0);
    expect(new Set(metrics.map((m) => m.code)).size).toBe(metrics.length);
    for (const metric of metrics) {
      expect(metric.options.length).toBeGreaterThan(1);
      expect(new Set(metric.options.map((o) => o.code)).size).toBe(metric.options.length);
    }
  });

  it.each(VERSIONS)('the default selection for v%s is scorable', (version) => {
    // If the metric table were missing a metric the spec requires, the library would
    // refuse the vector and the calculator would silently show no score.
    const vector = buildVector(version, defaultSelection(version));
    const scored = scoreCvss(vector);
    expect(scored, `default v${version} vector was not scorable: ${vector}`).not.toBeNull();
    expect(scored?.version).toBe(version);
  });

  it.each(VERSIONS)('a fresh v%s calculation reads 0.0 with no impact selected', (version) => {
    const scored = scoreCvss(buildVector(version, defaultSelection(version)));
    expect(scored?.score).toBe(0);
    expect(scored?.severity).toBe('INFORMATIONAL');
  });

  /**
   * The important one: exercise every option of every metric. A single wrong metric code
   * or illegal value makes the whole vector unscorable, which the UI would show as a
   * blank score rather than an error.
   */
  it.each(VERSIONS)('every individual option of v%s yields a scorable vector', (version) => {
    const base = defaultSelection(version);
    const failures: string[] = [];

    for (const metric of metricsFor(version)) {
      for (const option of metric.options) {
        const vector = buildVector(version, { ...base, [metric.code]: option.code });
        if (scoreCvss(vector) === null) {
          failures.push(`${metric.code}:${option.code} -> ${vector}`);
        }
      }
    }

    expect(failures).toEqual([]);
  });
});

describe('vector building and parsing', () => {
  it('emits metrics in the canonical specification order', () => {
    const vector = buildVector('3.1', defaultSelection('3.1'));
    expect(vector).toBe('CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:N');
  });

  it('round-trips a vector through parse and build', () => {
    const original = 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H';
    const parsed = parseVector(original);
    expect(parsed?.version).toBe('3.1');
    expect(buildVector('3.1', parsed?.selection ?? {})).toBe(original);
  });

  it('round-trips a v4.0 vector', () => {
    const original =
      'CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N';
    const parsed = parseVector(original);
    expect(parsed?.version).toBe('4.0');
    expect(buildVector('4.0', parsed?.selection ?? {})).toBe(original);
  });

  it('recovers the selection for the maximum-severity vector', () => {
    const parsed = parseVector('CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H');
    expect(parsed?.selection).toMatchObject({ AV: 'N', S: 'C', C: 'H', I: 'H', A: 'H' });
    expect(scoreCvss(buildVector('3.1', parsed?.selection ?? {}))?.score).toBe(10);
  });

  it('reports unknown metrics and illegal values rather than throwing', () => {
    // The stored vector comes from a free-text field, so it may contain anything.
    const parsed = parseVector('CVSS:3.1/AV:N/XX:9/AC:BOGUS/C:H');
    expect(parsed?.selection.AV).toBe('N');
    expect(parsed?.selection.C).toBe('H');
    // AC fell back to its default rather than taking the illegal value.
    expect(parsed?.selection.AC).toBe('L');
    expect(parsed?.selection.XX).toBeUndefined();
    expect(parsed?.dropped).toEqual(['XX:9', 'AC:BOGUS']);
  });

  it('names the Threat and Environmental metrics a pasted v4.0 vector would lose', () => {
    // A CNA-style vector as published in NVD. Applying the calculator rewrites it to Base
    // only, which raises the score (E:P discounts it), so the assessor has to be told.
    const parsed = parseVector(
      'CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:N/VI:H/VA:N/SC:N/SI:N/SA:N/E:P/CR:X/IR:X/AR:X/MAV:X/S:X/AU:X',
    );
    expect(parsed?.dropped).toEqual(['E:P']);
    expect(buildVector('4.0', parsed?.selection ?? {})).toBe(
      'CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:N/VI:H/VA:N/SC:N/SI:N/SA:N',
    );
  });

  it('carries nothing to warn about for a plain Base vector', () => {
    expect(parseVector('CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H')?.dropped).toEqual([]);
  });

  it('returns null for anything that is not a supported vector', () => {
    expect(parseVector(null)).toBeNull();
    expect(parseVector('')).toBeNull();
    expect(parseVector('CVSS:2.0/AV:N/AC:L/Au:N/C:P/I:P/A:P')).toBeNull();
    expect(parseVector('not a vector')).toBeNull();
  });

  it('preserves the severity band the scorer derives, for the UI to display', () => {
    const critical = scoreCvss('CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H');
    expect(critical?.severity).toBe('CRITICAL');

    const medium = scoreCvss('CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:N/I:H/A:N');
    expect(medium?.severity).toBe('MEDIUM');
  });
});
