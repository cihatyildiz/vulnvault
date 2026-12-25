import { describe, expect, it } from 'vitest';
import { ASSESSMENT_TYPES, type AssessmentType } from '@/db/schema/enums';
import {
  describeAttributes,
  describeFindingAttributes,
  type FindingAttributes,
} from '@/lib/findings/attributes';
import {
  emptyCustomFields,
  type FindingCustomFields,
  type FindingShape,
} from '@/lib/validation/custom-fields';

function isKind<K extends FindingShape>(
  value: FindingCustomFields,
  kind: K,
): value is Extract<FindingCustomFields, { kind: K }> {
  return value.kind === kind;
}

/** The zero value of a shape, narrowed so a test can spread realistic fields onto it. */
function zero<K extends FindingShape>(type: AssessmentType, kind: K) {
  const value = emptyCustomFields(type);
  if (!isKind(value, kind)) throw new Error(`${type} does not produce the ${kind} shape`);
  return value;
}

const row = (attributes: FindingAttributes, label: string) =>
  attributes.rows.find((candidate) => candidate.label === label);

describe('describeAttributes', () => {
  it('describes the zero value of every activity without throwing', () => {
    // The switch is exhaustive by type; this guards the runtime side of that promise.
    for (const type of ASSESSMENT_TYPES) {
      const attributes = describeAttributes(emptyCustomFields(type));
      expect(Array.isArray(attributes.rows)).toBe(true);
      expect(Array.isArray(attributes.blocks)).toBe(true);
    }
  });

  it('skips empty values rather than printing blank rows', () => {
    const attributes = describeAttributes({
      ...zero('PENTEST', 'PENTEST'),
      parameter: '',
      attackVector: undefined,
    });
    expect(row(attributes, 'Parameter')).toBeUndefined();
    expect(row(attributes, 'Attack vector')).toBeUndefined();
  });

  it('web: joins targets in a mono row and lifts the steps into a block', () => {
    const attributes = describeAttributes({
      ...zero('PENTEST', 'PENTEST'),
      targets: ['https://shop.example/search', 'https://shop.example/cart'],
      parameter: 'q',
      exploitability: 'THEORETICAL',
      stepsToReproduce: '1. Open the search page\n2. Submit the payload  ',
    });
    expect(row(attributes, 'Affected targets')).toEqual({
      label: 'Affected targets',
      value: 'https://shop.example/search, https://shop.example/cart',
      mono: true,
    });
    expect(row(attributes, 'Parameter')?.mono).toBe(true);
    expect(row(attributes, 'Exploitability')?.value).toBe('theoretical');
    expect(attributes.blocks).toEqual([
      { title: 'Steps to reproduce', markdown: '1. Open the search page\n2. Submit the payload' },
    ]);
  });

  it('network: combines port and protocol, service and version, and fences the proof', () => {
    const attributes = describeAttributes({
      ...zero('EXTERNAL_NETWORK', 'NETWORK'),
      hosts: ['203.0.113.10'],
      port: 445,
      protocol: 'TCP',
      service: 'Samba',
      serviceVersion: '4.1.0',
      cveIds: ['CVE-2017-7494'],
      proofCommand: 'nmap -sV -p445 203.0.113.10',
    });
    expect(row(attributes, 'Port')?.value).toBe('445/tcp');
    expect(row(attributes, 'Protocol')).toBeUndefined();
    expect(row(attributes, 'Service')?.value).toBe('Samba 4.1.0');
    expect(row(attributes, 'CVE')?.value).toBe('CVE-2017-7494');
    expect(attributes.blocks[0]?.markdown).toBe('```console\nnmap -sV -p445 203.0.113.10\n```');
  });

  it('network: falls back to a protocol row when no port is recorded', () => {
    const attributes = describeAttributes({ ...zero('EXTERNAL_NETWORK', 'NETWORK'), protocol: 'ICMP' });
    expect(row(attributes, 'Port')).toBeUndefined();
    expect(row(attributes, 'Protocol')?.value).toBe('ICMP');
  });

  it('social: derives each percentage from the stage before it', () => {
    const attributes = describeAttributes({
      ...zero('SOCIAL_ENGINEERING', 'SOCIAL'),
      targeted: 200,
      delivered: 180,
      opened: 90,
      clicked: 45,
      submittedCredentials: 9,
      reportedToSecurity: 18,
    });
    expect(row(attributes, 'Targeted')?.value).toBe('200');
    expect(row(attributes, 'Delivered')?.value).toBe('180 (90%)');
    expect(row(attributes, 'Opened')?.value).toBe('90 (50%)');
    expect(row(attributes, 'Clicked')?.value).toBe('45 (25%)');
    expect(row(attributes, 'Submitted credentials')?.value).toBe('9 (20%)');
    expect(row(attributes, 'Reported to security')?.value).toBe('18 (10%)');
  });

  it('social: omits the funnel entirely when nobody was targeted', () => {
    const attributes = describeAttributes(zero('SOCIAL_ENGINEERING', 'SOCIAL'));
    expect(row(attributes, 'Targeted')).toBeUndefined();
    expect(row(attributes, 'Delivered')).toBeUndefined();
  });

  it('code review: formats location, taint flow and a language-tagged snippet', () => {
    const attributes = describeAttributes({
      ...zero('SECURE_CODE_REVIEW', 'SECURE_CODE_REVIEW'),
      repoUrl: 'https://git.example/acme/shop',
      ref: 'main',
      filePath: 'src/coupons/repository.ts',
      lineStart: 42,
      lineEnd: 47,
      language: 'typescript',
      source: 'req.body.couponCode',
      sink: 'db.execute(raw)',
      codeSnippet: 'const raw = `select * from coupons where code = \'${code}\'`;',
    });
    expect(row(attributes, 'Repository')?.value).toBe('https://git.example/acme/shop @ main');
    expect(row(attributes, 'Location')?.value).toBe('src/coupons/repository.ts:42-47');
    expect(row(attributes, 'Taint flow')?.value).toBe('req.body.couponCode → db.execute(raw)');
    expect(attributes.blocks[0]?.title).toBe('Code');
    expect(attributes.blocks[0]?.markdown.startsWith('```typescript\n')).toBe(true);
  });

  it('code review: widens the fence when the snippet contains one', () => {
    const attributes = describeAttributes({
      ...zero('SECURE_CODE_REVIEW', 'SECURE_CODE_REVIEW'),
      codeSnippet: 'const doc = "```js\\nalert(1)\\n```";',
    });
    expect(attributes.blocks[0]?.markdown.startsWith('````text\n')).toBe(true);
    expect(attributes.blocks[0]?.markdown.endsWith('\n````')).toBe(true);
  });

  it('compliance: names the framework the assessor typed when it is OTHER', () => {
    const attributes = describeAttributes({
      ...zero('COMPLIANCE', 'COMPLIANCE'),
      framework: 'OTHER',
      frameworkOther: 'HIPAA',
      controlId: '164.312(a)(1)',
      controlTitle: 'Access control',
      auditStatus: 'NON_COMPLIANT',
    });
    expect(row(attributes, 'Framework')?.value).toBe('HIPAA');
    expect(row(attributes, 'Control')?.value).toBe('164.312(a)(1) — Access control');
    expect(row(attributes, 'Audit status')?.value).toBe('non compliant');
  });

  it('threat model: prints the matrix inputs the severity was derived from', () => {
    const attributes = describeAttributes({
      ...zero('THREAT_MODEL', 'THREAT_MODEL'),
      stride: ['SPOOFING', 'ELEVATION_OF_PRIVILEGE'],
      likelihood: 'LIKELY',
      impactRating: 'SEVERE',
    });
    expect(row(attributes, 'STRIDE')?.value).toBe('spoofing, elevation of privilege');
    expect(row(attributes, 'Likelihood × impact')?.value).toBe('likely × severe');
  });

  it('custom: one row per filled key/value pair', () => {
    const attributes = describeAttributes({
      ...zero('CUSTOM', 'CUSTOM'),
      fields: [
        { label: 'Ticket', value: 'SEC-1204', type: 'TEXT' },
        { label: 'Left blank', value: '', type: 'TEXT' },
      ],
    });
    expect(attributes.rows).toEqual([{ label: 'Ticket', value: 'SEC-1204', mono: false }]);
  });
});

describe('describeFindingAttributes', () => {
  it('falls back to the activity’s zero shape for a payload it cannot parse', () => {
    // Legacy or hand-edited rows must render, not crash the report.
    const fromGarbage = describeFindingAttributes('PENTEST', { kind: 'NETWORK', hosts: 'nope' });
    const fromNull = describeFindingAttributes('PENTEST', null);
    expect(fromGarbage).toEqual(describeAttributes(emptyCustomFields('PENTEST')));
    expect(fromNull).toEqual(fromGarbage);
  });
});
