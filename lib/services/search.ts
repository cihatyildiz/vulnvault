import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { db as defaultDb, type Database } from '@/db/client';
import type { AssessmentStatus, AssessmentType, FindingStatus, Severity } from '@/db/schema/enums';
import { ASSESSMENT_TYPES, SEVERITIES } from '@/db/schema/enums';

/*
 * Global search across findings, knowledge-base templates and projects.
 *
 * Findings and templates are matched against their stored `tsvector` columns and their
 * GIN indexes — `ILIKE '%term%'` over Markdown bodies degrades to a sequential scan as
 * soon as a library has a few thousand rows. Projects are matched with ILIKE on purpose:
 * the table is small, has no tsvector, and "acme" should match "Acme Payments" mid-word,
 * which full-text stemming would not do.
 */

/**
 * `ts_headline` markers. Control characters, so a snippet can be split into plain text
 * and highlighted runs without going near HTML — finding bodies contain live XSS
 * payloads and are never rendered as markup. A body containing these bytes could fake a
 * highlight, which is cosmetic and carries no injection risk.
 */
export const HL_START = '';
export const HL_END = '';

const HEADLINE_OPTIONS =
  `StartSel=${HL_START},StopSel=${HL_END},MaxWords=28,MinWords=12,ShortWord=2,MaxFragments=2,FragmentDelimiter= … `;

export const SEARCH_KINDS = ['FINDING', 'TEMPLATE', 'PROJECT'] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];

export const searchQuerySchema = z.object({
  q: z.string().trim().min(1).max(200),
  kinds: z.array(z.enum(SEARCH_KINDS)).min(1).default([...SEARCH_KINDS]),
  severities: z.array(z.enum(SEVERITIES)).optional(),
  types: z.array(z.enum(ASSESSMENT_TYPES)).optional(),
  /** Delivered work is still work; archived projects are included but labelled. */
  includeArchived: z.boolean().default(true),
  limitPerKind: z.number().int().min(1).max(100).default(25),
});

export type SearchQuery = z.input<typeof searchQuerySchema>;

export interface FindingHit {
  kind: 'FINDING';
  id: string;
  ref: string;
  title: string;
  severity: Severity;
  status: FindingStatus;
  type: AssessmentType;
  cweId: string | null;
  snippet: string;
  assessmentId: string;
  assessmentTitle: string;
  clientOrProjectName: string;
  archived: boolean;
  updatedAt: Date;
}

export interface TemplateHit {
  kind: 'TEMPLATE';
  id: string;
  title: string;
  assessmentType: AssessmentType;
  defaultSeverity: Severity;
  cweId: string | null;
  tags: string[];
  usageCount: number;
  snippet: string;
}

export interface ProjectHit {
  kind: 'PROJECT';
  id: string;
  title: string;
  clientOrProjectName: string;
  leadAssessor: string;
  status: AssessmentStatus;
  archived: boolean;
  findingCount: number;
  updatedAt: Date;
}

export interface SearchResults {
  q: string;
  findings: FindingHit[];
  templates: TemplateHit[];
  projects: ProjectHit[];
  /** True when a kind returned exactly `limitPerKind` rows, so more may exist. */
  truncated: Record<SearchKind, boolean>;
  total: number;
}

function emptyResults(q: string): SearchResults {
  return {
    q,
    findings: [],
    templates: [],
    projects: [],
    truncated: { FINDING: false, TEMPLATE: false, PROJECT: false },
    total: 0,
  };
}

/** `db.execute` requires an index signature on its row type. */
interface SqlRow {
  [column: string]: unknown;
}

interface FindingRow extends SqlRow {
  id: string;
  ref: string;
  title: string;
  severity: Severity;
  status: FindingStatus;
  type: AssessmentType;
  cwe_id: string | null;
  snippet: string;
  assessment_id: string;
  assessment_title: string;
  client_or_project_name: string;
  archived: boolean;
  updated_at: Date;
}

interface TemplateRow extends SqlRow {
  id: string;
  title: string;
  assessment_type: AssessmentType;
  default_severity: Severity;
  cwe_id: string | null;
  tags: string[];
  usage_count: number;
  snippet: string;
}

interface ProjectRow extends SqlRow {
  id: string;
  title: string;
  client_or_project_name: string;
  lead_assessor: string;
  status: AssessmentStatus;
  archived: boolean;
  finding_count: number;
  updated_at: Date;
}

/**
 * Runs the selected searches concurrently and returns them grouped by kind rather than
 * interleaved: an assessor looking for a template is not helped by findings ranking above
 * it, and the three kinds are not comparable on one relevance scale.
 */
export async function globalSearch(
  input: SearchQuery,
  db: Database = defaultDb,
): Promise<SearchResults> {
  const data = searchQuerySchema.parse(input);
  const term = data.q;
  const limit = data.limitPerKind;
  const wanted = new Set(data.kinds);

  // Reject a term that tokenises to nothing (punctuation only) before hitting the index.
  const [{ empty } = { empty: true }] = (
    await db.execute<{ empty: boolean } & SqlRow>(
      sql`select websearch_to_tsquery('english', ${term})::text = '' as empty`,
    )
  ).rows;

  /*
   * Enum filters bind one placeholder per value and compare against the column cast to
   * text. Zod has already narrowed these to known literals, so interpolating them would
   * also be safe — but a security tool should not carry a string-built WHERE clause for
   * the next reader to copy.
   */
  const list = (values: readonly string[]) => sql.join(values.map((value) => sql`${value}`), sql`, `);

  const severityFilter = data.severities?.length
    ? sql`and f.severity::text in (${list(data.severities)})`
    : sql``;
  const findingTypeFilter = data.types?.length
    ? sql`and f.type::text in (${list(data.types)})`
    : sql``;
  const templateTypeFilter = data.types?.length
    ? sql`and t.assessment_type::text in (${list(data.types)})`
    : sql``;

  const results = emptyResults(term);

  const [findingRows, templateRows, projectRows] = await Promise.all([
    wanted.has('FINDING') && !empty
      ? db.execute<FindingRow>(sql`
          with q as (select websearch_to_tsquery('english', ${term}) as query)
          select f.id, f.ref, f.title, f.severity, f.status, f.type, f.cwe_id,
                 f.updated_at,
                 a.id as assessment_id,
                 a.title as assessment_title,
                 a.client_or_project_name,
                 (a.archived_at is not null) as archived,
                 ts_headline(
                   'english',
                   concat_ws(' ', f.description, f.impact, f.remediation),
                   q.query,
                   ${HEADLINE_OPTIONS}
                 ) as snippet
          from findings f
          join assessments a on a.id = f.assessment_id
          cross join q
          where f.deleted_at is null
            and a.deleted_at is null
            and f.search_vector @@ q.query
            ${data.includeArchived ? sql`` : sql`and a.archived_at is null`}
            ${findingTypeFilter}
            ${severityFilter}
          order by ts_rank(f.search_vector, q.query) desc, f.severity_rank desc, f.updated_at desc
          limit ${limit}
        `)
      : null,
    wanted.has('TEMPLATE') && !empty
      ? db.execute<TemplateRow>(sql`
          with q as (select websearch_to_tsquery('english', ${term}) as query)
          select t.id, t.title, t.assessment_type, t.default_severity, t.cwe_id, t.tags,
                 t.usage_count,
                 ts_headline(
                   'english',
                   concat_ws(' ', t.description_template, t.impact_template, t.remediation_template),
                   q.query,
                   ${HEADLINE_OPTIONS}
                 ) as snippet
          from vulnerability_templates t
          cross join q
          where t.deleted_at is null
            and t.search_vector @@ q.query
            ${templateTypeFilter}
          order by ts_rank(t.search_vector, q.query) desc, t.usage_count desc
          limit ${limit}
        `)
      : null,
    wanted.has('PROJECT')
      ? db.execute<ProjectRow>(sql`
          select a.id, a.title, a.client_or_project_name, a.lead_assessor, a.status,
                 a.updated_at,
                 (a.archived_at is not null) as archived,
                 (
                   select count(*)::int from findings f
                   where f.assessment_id = a.id and f.deleted_at is null
                 ) as finding_count
          from assessments a
          where a.deleted_at is null
            ${data.includeArchived ? sql`` : sql`and a.archived_at is null`}
            and (
              a.title ilike ${'%' + term + '%'}
              or a.client_or_project_name ilike ${'%' + term + '%'}
              or a.lead_assessor ilike ${'%' + term + '%'}
            )
          order by a.updated_at desc
          limit ${limit}
        `)
      : null,
  ]);

  results.findings = (findingRows?.rows ?? []).map((row) => ({
    kind: 'FINDING' as const,
    id: row.id,
    ref: row.ref,
    title: row.title,
    severity: row.severity,
    status: row.status,
    type: row.type,
    cweId: row.cwe_id,
    snippet: row.snippet ?? '',
    assessmentId: row.assessment_id,
    assessmentTitle: row.assessment_title,
    clientOrProjectName: row.client_or_project_name,
    archived: row.archived,
    updatedAt: row.updated_at,
  }));

  results.templates = (templateRows?.rows ?? []).map((row) => ({
    kind: 'TEMPLATE' as const,
    id: row.id,
    title: row.title,
    assessmentType: row.assessment_type,
    defaultSeverity: row.default_severity,
    cweId: row.cwe_id,
    tags: row.tags ?? [],
    usageCount: row.usage_count,
    snippet: row.snippet ?? '',
  }));

  results.projects = (projectRows?.rows ?? []).map((row) => ({
    kind: 'PROJECT' as const,
    id: row.id,
    title: row.title,
    clientOrProjectName: row.client_or_project_name,
    leadAssessor: row.lead_assessor,
    status: row.status,
    archived: row.archived,
    findingCount: row.finding_count,
    updatedAt: row.updated_at,
  }));

  results.truncated = {
    FINDING: results.findings.length === limit,
    TEMPLATE: results.templates.length === limit,
    PROJECT: results.projects.length === limit,
  };
  results.total = results.findings.length + results.templates.length + results.projects.length;
  return results;
}

/**
 * Splits a `ts_headline` snippet into plain and highlighted runs, so the caller renders
 * text nodes rather than HTML. Odd indices are the matches.
 */
export function splitHighlights(snippet: string): { text: string; match: boolean }[] {
  const out: { text: string; match: boolean }[] = [];
  for (const [index, chunk] of snippet.split(HL_START).entries()) {
    if (index === 0) {
      if (chunk) out.push({ text: chunk, match: false });
      continue;
    }
    const [matched = '', ...rest] = chunk.split(HL_END);
    if (matched) out.push({ text: matched, match: true });
    const tail = rest.join(HL_END);
    if (tail) out.push({ text: tail, match: false });
  }
  return out;
}
