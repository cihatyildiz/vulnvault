import { describe, expect, it } from 'vitest';
import { ASSESSMENT_TYPES } from '@/db/schema/enums';
import {
  ASSESSMENT_TYPE_LABELS,
  CATEGORY_BY_ACTIVITY,
  REF_PREFIX_BY_ACTIVITY,
  customFieldsSchemaFor,
  emptyCustomFields,
  findingCustomFieldsSchema,
  parseCustomFieldsSafe,
  shapeForActivity,
} from '@/lib/validation/custom-fields';

describe('finding custom fields union', () => {
  it('has a schema and a valid zero value for every activity', () => {
    for (const type of ASSESSMENT_TYPES) {
      expect(customFieldsSchemaFor(type)).toBeDefined();
      const zero = emptyCustomFields(type);
      // `kind` is the attribute shape, which several activities share.
      expect(zero.kind).toBe(shapeForActivity(type));
      // The zero value must itself be valid, or a newly created finding is born invalid.
      expect(findingCustomFieldsSchema.safeParse(zero).success).toBe(true);
    }
  });

  it('maps the web disciplines onto one shared shape', () => {
    for (const type of ['EXTERNAL_WEB_APP', 'INTERNAL_WEB_APP', 'API_TEST', 'RED_TEAM'] as const) {
      expect(shapeForActivity(type)).toBe('PENTEST');
    }
  });

  it('gives network testing a different shape from web testing', () => {
    // The whole point of the taxonomy: a network finding records host/port/service, not
    // a URL and parameter.
    expect(shapeForActivity('EXTERNAL_NETWORK')).toBe('NETWORK');
    expect(shapeForActivity('INTERNAL_NETWORK')).toBe('NETWORK');
    expect(shapeForActivity('EXTERNAL_WEB_APP')).not.toBe(shapeForActivity('EXTERNAL_NETWORK'));
    expect(shapeForActivity('SOCIAL_ENGINEERING')).toBe('SOCIAL');
  });

  it('assigns every activity a category and a ref prefix', () => {
    for (const type of ASSESSMENT_TYPES) {
      expect(CATEGORY_BY_ACTIVITY[type]).toBeDefined();
      expect(REF_PREFIX_BY_ACTIVITY[type]).toMatch(/^[A-Z0-9]{1,8}$/);
      expect(ASSESSMENT_TYPE_LABELS[type]).toBeTruthy();
    }
  });

  it('rejects a payload whose kind does not match its shape', () => {
    const result = findingCustomFieldsSchema.safeParse({
      kind: 'THREAT_MODEL',
      targets: ['https://example.com'],
    });
    expect(result.success).toBe(false);
  });

  it('rejects an unknown kind', () => {
    expect(findingCustomFieldsSchema.safeParse({ kind: 'MAGIC' }).success).toBe(false);
  });
});

describe('PENTEST fields', () => {
  it('accepts a full payload and defaults exploitability', () => {
    const parsed = findingCustomFieldsSchema.parse({
      kind: 'PENTEST',
      targets: ['https://shop.example/search'],
      attackVector: 'Unauthenticated GET',
    });
    expect(parsed.kind).toBe('PENTEST');
    if (parsed.kind !== 'PENTEST') throw new Error('narrowing failed');
    expect(parsed.exploitability).toBe('PROVEN');
  });
});

describe('THREAT_MODEL fields', () => {
  it('requires at least one STRIDE category', () => {
    const result = findingCustomFieldsSchema.safeParse({
      kind: 'THREAT_MODEL',
      stride: [],
      likelihood: 'POSSIBLE',
      impactRating: 'MAJOR',
      mitigationStatus: 'UNMITIGATED',
    });
    expect(result.success).toBe(false);
  });

  it('rejects an invalid STRIDE category', () => {
    const result = findingCustomFieldsSchema.safeParse({
      kind: 'THREAT_MODEL',
      stride: ['CONFUSION'],
      likelihood: 'POSSIBLE',
      impactRating: 'MAJOR',
      mitigationStatus: 'UNMITIGATED',
    });
    expect(result.success).toBe(false);
  });
});

describe('SECURE_CODE_REVIEW fields', () => {
  it('rejects a line range that ends before it starts', () => {
    const result = findingCustomFieldsSchema.safeParse({
      kind: 'SECURE_CODE_REVIEW',
      lineStart: 50,
      lineEnd: 10,
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['lineEnd']);
  });

  it('accepts a single-line finding with no end line', () => {
    expect(
      findingCustomFieldsSchema.safeParse({ kind: 'SECURE_CODE_REVIEW', lineStart: 50 }).success,
    ).toBe(true);
  });
});

describe('COMPLIANCE fields', () => {
  it('requires frameworkOther when the framework is OTHER', () => {
    const result = findingCustomFieldsSchema.safeParse({
      kind: 'COMPLIANCE',
      framework: 'OTHER',
      controlId: 'X.1',
      auditStatus: 'NON_COMPLIANT',
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['frameworkOther']);
  });

  it('accepts OTHER with a named framework', () => {
    expect(
      findingCustomFieldsSchema.safeParse({
        kind: 'COMPLIANCE',
        framework: 'OTHER',
        frameworkOther: 'HIPAA',
        controlId: '164.312(a)(1)',
        auditStatus: 'COMPENSATING_CONTROL',
      }).success,
    ).toBe(true);
  });

  it('requires a control id', () => {
    expect(
      findingCustomFieldsSchema.safeParse({
        kind: 'COMPLIANCE',
        framework: 'SOC2',
        controlId: '',
        auditStatus: 'NON_COMPLIANT',
      }).success,
    ).toBe(false);
  });
});

describe('parseCustomFieldsSafe', () => {
  it('falls back to the zero value for a legacy or corrupt row', () => {
    // A row written before a schema change must not crash a page render.
    const result = parseCustomFieldsSafe('PENTEST', { kind: 'PENTEST', targets: 'not-an-array' });
    expect(result.ok).toBe(false);
    expect(result.data.kind).toBe('PENTEST');
  });

  it('falls back when the stored kind disagrees with the finding type', () => {
    const result = parseCustomFieldsSafe('COMPLIANCE', { kind: 'PENTEST', targets: [] });
    expect(result.ok).toBe(false);
    expect(result.data.kind).toBe('COMPLIANCE');
  });

  it('reports success for a valid payload', () => {
    const result = parseCustomFieldsSafe('PENTEST', {
      kind: 'PENTEST',
      targets: [],
      exploitability: 'PROVEN',
    });
    expect(result.ok).toBe(true);
  });

  it('handles the empty-object default written by the database', () => {
    const result = parseCustomFieldsSafe('CUSTOM', {});
    expect(result.ok).toBe(false);
    expect(result.data).toEqual({ kind: 'CUSTOM', fields: [] });
  });
});
