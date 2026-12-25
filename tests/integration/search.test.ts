import { beforeEach, describe, expect, it } from 'vitest';
import { archiveAssessment, createAssessment, softDeleteAssessment } from '@/lib/services/assessments';
import { createFinding, softDeleteFinding } from '@/lib/services/findings';
import { upsertTemplate } from '@/lib/services/knowledge-base';
import { globalSearch, splitHighlights, HL_END, HL_START } from '@/lib/services/search';
import { makeAssessment, truncateAll } from '../helpers/db';

beforeEach(truncateAll);

async function corpus() {
  const web = await createAssessment({
    title: 'Acme Payments Platform Review',
    clientOrProjectName: 'Acme Retail',
    type: 'EXTERNAL_WEB_APP',
    activityTypes: ['EXTERNAL_WEB_APP', 'EXTERNAL_NETWORK'],
    leadAssessor: 'Dana Whitfield',
  });
  const sqli = await createFinding({
    assessmentId: web.id,
    title: 'SQL injection in the promo code parameter',
    type: 'EXTERNAL_WEB_APP',
    severity: 'CRITICAL',
    cweId: 'CWE-89',
    description: 'The promoCode parameter is concatenated into a SQL statement.',
    impact: 'An attacker can read the whole orders database.',
    remediation: 'Parameterise the query.',
  });
  const smb = await createFinding({
    assessmentId: web.id,
    title: 'Obsolete SMB service exposed',
    type: 'EXTERNAL_NETWORK',
    severity: 'HIGH',
    description: 'An unauthenticated SMBv1 listener answers on the perimeter.',
  });
  const template = await upsertTemplate({
    title: 'SQL Injection in {{parameter}}',
    assessmentType: 'EXTERNAL_WEB_APP',
    cweId: 'CWE-89',
    defaultSeverity: 'CRITICAL',
    descriptionTemplate: 'The `{{parameter}}` parameter is concatenated into a SQL statement.',
    remediationTemplate: 'Use prepared statements everywhere.',
  });
  return { web, sqli, smb, template };
}

describe('global search', () => {
  it('finds a finding by body text and reports its project', async () => {
    const { web, sqli } = await corpus();
    const results = await globalSearch({ q: 'concatenated' });

    expect(results.findings.map((hit) => hit.id)).toContain(sqli.id);
    const hit = results.findings.find((row) => row.id === sqli.id);
    expect(hit).toMatchObject({
      kind: 'FINDING',
      ref: sqli.ref,
      severity: 'CRITICAL',
      assessmentId: web.id,
      assessmentTitle: 'Acme Payments Platform Review',
      clientOrProjectName: 'Acme Retail',
      archived: false,
    });
  });

  it('matches a CWE identifier and a stemmed phrase', async () => {
    const { sqli } = await corpus();
    expect((await globalSearch({ q: 'CWE-89' })).findings.map((h) => h.id)).toContain(sqli.id);
    // "injected"/"injection" share a stem, and the two words are matched as a phrase.
    expect((await globalSearch({ q: 'sql injection' })).findings.map((h) => h.id)).toContain(
      sqli.id,
    );
  });

  it('searches templates and projects as well as findings', async () => {
    const { web, template } = await corpus();
    const results = await globalSearch({ q: 'prepared statements' });
    expect(results.templates.map((hit) => hit.id)).toEqual([template.id]);

    // Projects match on name rather than full text, so a partial word works.
    const byClient = await globalSearch({ q: 'acme' });
    expect(byClient.projects.map((hit) => hit.id)).toEqual([web.id]);
    expect(byClient.projects[0]?.findingCount).toBe(2);
  });

  it('matches a project by lead assessor', async () => {
    const { web } = await corpus();
    expect((await globalSearch({ q: 'whitfield' })).projects.map((h) => h.id)).toEqual([web.id]);
  });

  it('limits the search to one kind when asked', async () => {
    await corpus();
    const results = await globalSearch({ q: 'sql', kinds: ['TEMPLATE'] });
    expect(results.templates.length).toBe(1);
    expect(results.findings).toEqual([]);
    expect(results.projects).toEqual([]);
  });

  it('filters by severity and by activity type', async () => {
    const { sqli, smb } = await corpus();
    const critical = await globalSearch({ q: 'parameter OR listener', severities: ['CRITICAL'] });
    expect(critical.findings.map((hit) => hit.id)).toEqual([sqli.id]);

    const network = await globalSearch({ q: 'smbv1', types: ['EXTERNAL_NETWORK'] });
    expect(network.findings.map((hit) => hit.id)).toEqual([smb.id]);
    // The type filter applies to templates too, which are all web here.
    expect(network.templates).toEqual([]);
  });

  it('omits soft-deleted findings and projects', async () => {
    const { sqli, smb, web } = await corpus();
    await softDeleteFinding(sqli.id);
    expect((await globalSearch({ q: 'concatenated' })).findings).toEqual([]);

    await softDeleteAssessment(web.id);
    expect((await globalSearch({ q: 'smbv1' })).findings).toEqual([]);
    expect((await globalSearch({ q: 'acme' })).projects).toEqual([]);
    expect(smb.id).toBeTruthy();
  });

  it('includes archived work by default and can exclude it', async () => {
    const { web, sqli } = await corpus();
    await archiveAssessment(web.id);

    const included = await globalSearch({ q: 'concatenated' });
    expect(included.findings.map((hit) => hit.id)).toEqual([sqli.id]);
    expect(included.findings[0]?.archived).toBe(true);

    const excluded = await globalSearch({ q: 'concatenated', includeArchived: false });
    expect(excluded.findings).toEqual([]);
    expect((await globalSearch({ q: 'acme', includeArchived: false })).projects).toEqual([]);
  });

  it('returns nothing for a term that tokenises to nothing, without erroring', async () => {
    await corpus();
    const results = await globalSearch({ q: '!!! ???' });
    expect(results.findings).toEqual([]);
    expect(results.templates).toEqual([]);
    // The project name search is a plain ILIKE, so it is unaffected by tokenisation.
    expect(results.projects).toEqual([]);
  });

  it('treats a search term as data, not as SQL or as a tsquery operator', async () => {
    const { web } = await corpus();
    // Terms an assessor genuinely pastes from testing.
    for (const term of ["' OR 1=1 --", "'; drop table findings; --", 'a & b | !c', "\\'"]) {
      const results = await globalSearch({ q: term });
      expect(results.total).toBeGreaterThanOrEqual(0);
    }
    // The corpus is still there.
    expect((await globalSearch({ q: 'acme' })).projects.map((h) => h.id)).toEqual([web.id]);
  });

  it('reports truncation so the UI can say there are more', async () => {
    const project = await makeAssessment('PENTEST', 'PT');
    for (let index = 0; index < 3; index += 1) {
      await createFinding({
        assessmentId: project.id,
        title: `Repeated cross-site scripting ${index}`,
        description: 'A reflected cross-site scripting issue.',
      });
    }
    const results = await globalSearch({ q: 'scripting', limitPerKind: 2 });
    expect(results.findings).toHaveLength(2);
    expect(results.truncated.FINDING).toBe(true);
  });

  it('rejects an empty query rather than scanning everything', async () => {
    await expect(globalSearch({ q: '   ' })).rejects.toThrow();
  });
});

describe('snippet highlighting', () => {
  it('marks the matched run and leaves the rest as plain text', async () => {
    await corpus();
    const [hit] = (await globalSearch({ q: 'concatenated', kinds: ['FINDING'] })).findings;
    const runs = splitHighlights(hit?.snippet ?? '');
    expect(runs.some((run) => run.match && /concatenated/i.test(run.text))).toBe(true);
    // Reassembling the runs gives back the snippet without the markers.
    expect(runs.map((run) => run.text).join('')).toBe(
      (hit?.snippet ?? '').split(HL_START).join('').split(HL_END).join(''),
    );
  });

  it('handles a snippet with no match and an empty snippet', () => {
    expect(splitHighlights('plain text only')).toEqual([{ text: 'plain text only', match: false }]);
    expect(splitHighlights('')).toEqual([]);
  });
});
