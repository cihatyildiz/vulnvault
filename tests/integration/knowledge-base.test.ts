import { beforeEach, describe, expect, it } from 'vitest';
import {
  createTemplateFromFinding,
  exportKnowledgeBase,
  getTemplate,
  importKnowledgeBase,
  importTemplateToFinding,
  listTemplates,
  softDeleteTemplate,
  templatePlaceholders,
  templateVariablePreview,
  upsertTemplate,
} from '@/lib/services/knowledge-base';
import { createFinding, getFinding } from '@/lib/services/findings';
import { upsertVariable, variableMap } from '@/lib/services/project-config';
import { applyPlaceholders, extractPlaceholders } from '@/lib/validation/knowledge-base';
import { makeAssessment, truncateAll } from '../helpers/db';

beforeEach(truncateAll);

const SQLI_TEMPLATE = {
  title: 'SQL Injection in {{parameter}}',
  assessmentType: 'PENTEST' as const,
  cweId: 'CWE-89',
  defaultSeverity: 'CRITICAL' as const,
  descriptionTemplate:
    'The `{{parameter}}` parameter on `{{target}}` is concatenated into a SQL statement. `{{payload}}` altered the query.',
  impactTemplate: 'An attacker can read the database behind `{{target}}`.',
  remediationTemplate: 'Parameterise every query reachable from `{{parameter}}`.',
  variables: [
    { name: 'target', label: 'Target URL', type: 'URL' as const, required: true },
    { name: 'parameter', label: 'Parameter', type: 'TEXT' as const, required: true },
    { name: 'payload', label: 'Payload', type: 'TEXT' as const, required: false, defaultValue: "' OR 1=1 -- " },
  ],
  tags: ['injection', 'owasp-a03'],
};

describe('placeholder extraction and substitution', () => {
  it('finds distinct tokens in first-seen order', () => {
    expect(extractPlaceholders('{{b}} then {{a}} then {{b}}')).toEqual(['b', 'a']);
  });

  it('tolerates whitespace inside the braces', () => {
    expect(extractPlaceholders('{{ target }}')).toEqual(['target']);
  });

  it('leaves an unfilled token verbatim rather than blanking it', () => {
    // A blanked token silently produces "The parameter  is vulnerable".
    expect(applyPlaceholders('a {{x}} b', {})).toBe('a {{x}} b');
    expect(applyPlaceholders('a {{x}} b', { x: '' })).toBe('a {{x}} b');
  });

  it('does not re-expand a replacement value that itself looks like a token', () => {
    expect(applyPlaceholders('{{a}}', { a: '{{b}}', b: 'boom' })).toBe('{{b}}');
  });
});

describe('template CRUD', () => {
  it('creates, reads and soft-deletes a template', async () => {
    const template = await upsertTemplate(SQLI_TEMPLATE);
    expect(template.variables).toHaveLength(3);
    expect(await getTemplate(template.id)).not.toBeNull();

    await softDeleteTemplate(template.id);
    expect(await getTemplate(template.id)).toBeNull();
    expect((await listTemplates()).total).toBe(0);
  });

  it('updates in place when an id is supplied', async () => {
    const created = await upsertTemplate(SQLI_TEMPLATE);
    const updated = await upsertTemplate({ ...SQLI_TEMPLATE, id: created.id, title: 'Renamed' });
    expect(updated.id).toBe(created.id);
    expect((await listTemplates()).total).toBe(1);
  });

  it('filters by assessment type and tag, and full-text searches', async () => {
    await upsertTemplate(SQLI_TEMPLATE);
    await upsertTemplate({
      ...SQLI_TEMPLATE,
      title: 'Missing MFA',
      assessmentType: 'COMPLIANCE',
      descriptionTemplate: 'Single factor authentication on the administrative console.',
      tags: ['soc2'],
    });

    expect((await listTemplates({ assessmentType: 'COMPLIANCE' })).total).toBe(1);
    expect((await listTemplates({ tags: ['injection'] })).total).toBe(1);
    expect((await listTemplates({ search: 'administrative' })).total).toBe(1);
  });

  it('rejects duplicate variable names', async () => {
    await expect(
      upsertTemplate({
        ...SQLI_TEMPLATE,
        variables: [
          { name: 'target', type: 'TEXT', required: false },
          { name: 'target', type: 'TEXT', required: false },
        ],
      }),
    ).rejects.toThrow(/unique/i);
  });

  it('lists the placeholders a template will ask for', async () => {
    const template = await upsertTemplate(SQLI_TEMPLATE);
    expect(templatePlaceholders(template).sort()).toEqual(['parameter', 'payload', 'target']);
  });
});

describe('importing a template into a finding', () => {
  it('substitutes explicit values and links the source template', async () => {
    const assessment = await makeAssessment('PENTEST', 'PT');
    const template = await upsertTemplate(SQLI_TEMPLATE);

    const result = await importTemplateToFinding({
      templateId: template.id,
      assessmentId: assessment.id,
      placeholders: { target: 'https://shop.example', parameter: 'q' },
    });

    expect(result.finding.title).toBe('SQL Injection in q');
    expect(result.finding.description).toContain('https://shop.example');
    expect(result.finding.sourceTemplateId).toBe(template.id);
    expect(result.unresolvedPlaceholders).toEqual([]);
    expect(result.duplicateOfFindingRef).toBeNull();
  });

  it('fills unspecified variables from the project globals', async () => {
    const assessment = await makeAssessment('PENTEST', 'PT');
    await upsertVariable({ assessmentId: assessment.id, name: 'target', value: 'https://project.example' });
    await upsertVariable({ assessmentId: assessment.id, name: 'parameter', value: 'search' });
    const template = await upsertTemplate(SQLI_TEMPLATE);

    const result = await importTemplateToFinding({
      templateId: template.id,
      assessmentId: assessment.id,
    });

    expect(result.finding.title).toBe('SQL Injection in search');
    expect(result.finding.description).toContain('https://project.example');
    // The payload comes from the template default, not the project.
    expect(result.finding.description).toContain("' OR 1=1 -- ");
    expect(result.resolvedVariables.find((v) => v.name === 'target')?.source).toBe('PROJECT');
    expect(result.resolvedVariables.find((v) => v.name === 'payload')?.source).toBe(
      'TEMPLATE_DEFAULT',
    );
  });

  it('prefers an explicit value over the project global', async () => {
    const assessment = await makeAssessment('PENTEST', 'PT');
    await upsertVariable({ assessmentId: assessment.id, name: 'target', value: 'https://project.example' });
    await upsertVariable({ assessmentId: assessment.id, name: 'parameter', value: 'search' });
    const template = await upsertTemplate(SQLI_TEMPLATE);

    const result = await importTemplateToFinding({
      templateId: template.id,
      assessmentId: assessment.id,
      placeholders: { target: 'https://explicit.example' },
    });

    expect(result.finding.description).toContain('https://explicit.example');
    expect(result.resolvedVariables.find((v) => v.name === 'target')?.source).toBe('EXPLICIT');
  });

  it('refuses when a required variable has no value anywhere', async () => {
    const assessment = await makeAssessment('PENTEST', 'PT');
    const template = await upsertTemplate(SQLI_TEMPLATE);

    await expect(
      importTemplateToFinding({ templateId: template.id, assessmentId: assessment.id }),
    ).rejects.toThrow(/requires values for: .*target|parameter/);
  });

  it('can ignore project globals when importing into a different project', async () => {
    const assessment = await makeAssessment('PENTEST', 'PT');
    await upsertVariable({ assessmentId: assessment.id, name: 'target', value: 'https://project.example' });
    await upsertVariable({ assessmentId: assessment.id, name: 'parameter', value: 'q' });
    const template = await upsertTemplate(SQLI_TEMPLATE);

    await expect(
      importTemplateToFinding({
        templateId: template.id,
        assessmentId: assessment.id,
        useProjectVariables: false,
      }),
    ).rejects.toThrow(/requires values/);
  });

  it('increments the usage count and warns about a repeat import', async () => {
    const assessment = await makeAssessment('PENTEST', 'PT');
    const template = await upsertTemplate(SQLI_TEMPLATE);
    const values = { target: 'https://shop.example', parameter: 'q' };

    await importTemplateToFinding({ templateId: template.id, assessmentId: assessment.id, placeholders: values });
    const second = await importTemplateToFinding({
      templateId: template.id,
      assessmentId: assessment.id,
      placeholders: values,
    });

    expect(second.duplicateOfFindingRef).toBe('PT-001');
    expect((await getTemplate(template.id))?.usageCount).toBe(2);
  });

  it('previews which variables the project can already fill', async () => {
    const assessment = await makeAssessment('PENTEST', 'PT');
    await upsertVariable({ assessmentId: assessment.id, name: 'target', value: 'https://project.example' });
    const template = await upsertTemplate(SQLI_TEMPLATE);

    const preview = await templateVariablePreview(template.id, assessment.id);
    const byName = new Map(preview.variables.map((v) => [v.name, v]));

    expect(byName.get('target')?.source).toBe('PROJECT');
    expect(byName.get('payload')?.source).toBe('TEMPLATE_DEFAULT');
    expect(byName.get('parameter')?.source).toBe('UNRESOLVED');
    expect(preview.missingRequired).toEqual(['parameter']);
  });

  it('respects the project scope when importing', async () => {
    const assessment = await makeAssessment('COMPLIANCE', 'AUD');
    const template = await upsertTemplate(SQLI_TEMPLATE);

    await expect(
      importTemplateToFinding({
        templateId: template.id,
        assessmentId: assessment.id,
        placeholders: { target: 'x', parameter: 'y' },
      }),
    ).rejects.toThrow(/not in this project's scope/);
  });
});

describe('saving a finding as a template', () => {
  it('parameterises the target-specific literals', async () => {
    const assessment = await makeAssessment('PENTEST', 'PT');
    const finding = await createFinding({
      assessmentId: assessment.id,
      title: 'SQL Injection in q on shop.example',
      severity: 'CRITICAL',
      cweId: 'CWE-89',
      description: 'The `q` parameter on https://shop.example is concatenated into SQL.',
      impact: 'Full read of the database behind https://shop.example.',
      remediation: 'Parameterise the `q` lookup.',
    });

    const { template, replacements } = await createTemplateFromFinding({
      findingId: finding.id,
      tags: ['injection'],
      parameterize: [
        { literal: 'https://shop.example', variable: 'target', label: 'Target URL' },
        { literal: 'q', variable: 'parameter', label: 'Parameter', required: true },
      ],
    });

    expect(template.descriptionTemplate).toContain('{{target}}');
    expect(template.descriptionTemplate).not.toContain('shop.example');
    expect(template.impactTemplate).toContain('{{target}}');
    expect(template.variables.map((v) => v.name).sort()).toEqual(['parameter', 'target']);
    expect(replacements.target).toBe(2);
    expect(template.assessmentType).toBe('PENTEST');
    expect(template.defaultSeverity).toBe('CRITICAL');
    expect(template.createdFromFindingId).toBe(finding.id);
  });

  it('replaces the longest literal first so no fragment is left behind', async () => {
    const assessment = await makeAssessment('PENTEST', 'PT');
    const finding = await createFinding({
      assessmentId: assessment.id,
      title: 'Issue',
      description: 'Endpoint https://shop.example/search on host https://shop.example.',
    });

    const { template } = await createTemplateFromFinding({
      findingId: finding.id,
      parameterize: [
        { literal: 'https://shop.example', variable: 'host' },
        { literal: 'https://shop.example/search', variable: 'endpoint' },
      ],
    });

    expect(template.descriptionTemplate).toContain('{{endpoint}}');
    expect(template.descriptionTemplate).toContain('{{host}}');
    // Would be "{{host}}/search" if the shorter literal had been applied first.
    expect(template.descriptionTemplate).not.toContain('{{host}}/search');
  });

  it('round-trips: finding -> template -> new finding in another project', async () => {
    const source = await makeAssessment('PENTEST', 'PT');
    const finding = await createFinding({
      assessmentId: source.id,
      title: 'IDOR on orders',
      severity: 'HIGH',
      description: 'GET https://api.example/orders/{id} does not check ownership.',
      remediation: 'Check ownership on https://api.example/orders/{id}.',
    });

    const { template } = await createTemplateFromFinding({
      findingId: finding.id,
      parameterize: [{ literal: 'https://api.example', variable: 'apiBase', required: true }],
    });

    const target = await makeAssessment('PENTEST', 'PT2');
    const imported = await importTemplateToFinding({
      templateId: template.id,
      assessmentId: target.id,
      placeholders: { apiBase: 'https://api.other.example' },
    });

    expect(imported.finding.description).toContain('https://api.other.example');
    expect(imported.finding.severity).toBe('HIGH');
    expect(imported.finding.ref).toBe('PT2-001');
  });

  it('optionally captures the literals as project variables', async () => {
    const assessment = await makeAssessment('PENTEST', 'PT');
    const finding = await createFinding({
      assessmentId: assessment.id,
      title: 'Issue',
      description: 'On https://shop.example.',
    });

    await createTemplateFromFinding({
      findingId: finding.id,
      parameterize: [{ literal: 'https://shop.example', variable: 'target' }],
      saveLiteralsAsProjectVariables: true,
    });

    expect((await variableMap(assessment.id)).target).toBe('https://shop.example');
  });

  it('leaves the source finding untouched', async () => {
    const assessment = await makeAssessment('PENTEST', 'PT');
    const finding = await createFinding({
      assessmentId: assessment.id,
      title: 'Issue',
      description: 'On https://shop.example.',
    });

    await createTemplateFromFinding({
      findingId: finding.id,
      parameterize: [{ literal: 'https://shop.example', variable: 'target' }],
    });

    const reloaded = await getFinding(finding.id);
    expect(reloaded?.description).toBe('On https://shop.example.');
  });
});

describe('knowledge base portability', () => {
  it('exports and re-imports templates including their variables', async () => {
    await upsertTemplate(SQLI_TEMPLATE);
    const bundle = await exportKnowledgeBase();
    expect(bundle.templates[0]?.variables).toHaveLength(3);

    await truncateAll();
    const { imported } = await importKnowledgeBase(bundle);

    expect(imported).toBe(1);
    const { rows } = await listTemplates();
    expect(rows[0]?.title).toBe(SQLI_TEMPLATE.title);
    expect(rows[0]?.variables).toHaveLength(3);
  });

  it('skips malformed entries rather than aborting the whole import', async () => {
    const { imported } = await importKnowledgeBase({
      templates: [SQLI_TEMPLATE, { title: '' }, { nonsense: true }],
    });
    expect(imported).toBe(1);
  });

  it('rejects a bundle with no templates array', async () => {
    await expect(importKnowledgeBase({})).rejects.toThrow(/templates array/);
  });
});

describe('multi-activity template filtering', () => {
  it('filters to a set of activity types in SQL', async () => {
    // The workspace shows only templates matching the project's selected scope, which
    // is a set — so this has to be a single query, not a client-side filter.
    await upsertTemplate(SQLI_TEMPLATE);
    await upsertTemplate({ ...SQLI_TEMPLATE, title: 'Threat', assessmentType: 'THREAT_MODEL' });
    await upsertTemplate({ ...SQLI_TEMPLATE, title: 'Audit', assessmentType: 'COMPLIANCE' });
    await upsertTemplate({ ...SQLI_TEMPLATE, title: 'Graybox', assessmentType: 'GRAYBOX_TEST' });

    const scoped = await listTemplates({ assessmentTypes: ['PENTEST', 'THREAT_MODEL'] });
    expect(scoped.total).toBe(2);
    expect(scoped.rows.map((row) => row.assessmentType).sort()).toEqual([
      'PENTEST',
      'THREAT_MODEL',
    ]);

    const all = await listTemplates({});
    expect(all.total).toBe(4);
  });

  it('rejects an empty type set rather than silently returning everything', async () => {
    await expect(listTemplates({ assessmentTypes: [] })).rejects.toThrow();
  });
});
