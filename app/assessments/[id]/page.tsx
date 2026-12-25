import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Archive, FileDown, Plus, RotateCcw, Search } from 'lucide-react';
import { getAssessment } from '@/lib/services/assessments';
import { awaitingRetestCount, getFinding, listFindings } from '@/lib/services/findings';
import { DeletedFindingsPanel } from '@/components/workspace/deleted-findings-panel';
import { ContactsPanel } from '@/components/workspace/contacts-panel';
import { listVariables } from '@/lib/services/project-config';
import { listReportsForAssessment } from '@/lib/services/reports';
import { FindingEditor } from '@/components/workspace/finding-editor';
import { FindingList } from '@/components/workspace/finding-list';
import { ImportTemplateDialog } from '@/components/workspace/import-template-dialog';
import { NewFindingButton } from '@/components/workspace/new-finding-button';
import { ProjectVariablesPanel } from '@/components/workspace/project-variables-panel';
import { CreateReportButton } from '@/components/workspace/create-report-button';
import { ArchiveButton } from '@/components/archive-button';
import { RetentionPanel } from '@/components/retention/retention-panel';
import { StatusSelect } from '@/components/workspace/status-select';
import { STATUS_CLASSES, STATUS_LABELS } from '@/lib/validation/project-status';
import { ASSESSMENT_TYPE_LABELS } from '@/lib/validation/custom-fields';
import { FINDING_STATUSES, SEVERITIES } from '@/db/schema/enums';
import { humanize } from '@/lib/format';
import { Button } from '@/components/ui/button';

export const dynamic = 'force-dynamic';

/**
 * The finding workspace — the page an assessor spends the engagement in.
 *
 * A filterable list on the left, the editor on the right, and the project's own panels
 * above. Every filter lives in the URL rather than in client state, so a narrowed list
 * survives a refresh and can be sent to yourself as a link. The busiest read path in the
 * app, which is why the queries are one `Promise.all` and the selected finding loads
 * alongside the list rather than after it.
 */
interface PageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    finding?: string;
    severity?: string;
    status?: string;
    q?: string;
    retest?: string;
    sort?: string;
  }>;
}

const SORTS = ['SEVERITY', 'REF', 'MANUAL', 'UPDATED'] as const;
type Sort = (typeof SORTS)[number];

const SORT_LABELS: Record<Sort, string> = {
  SEVERITY: 'Worst first',
  REF: 'Reference',
  MANUAL: 'Manual order',
  UPDATED: 'Recently edited',
};

function isSort(value: string | undefined): value is Sort {
  return Boolean(value) && (SORTS as readonly string[]).includes(value as string);
}

export default async function AssessmentPage({ params, searchParams }: PageProps) {
  const { id } = await params;
  const filters = await searchParams;

  const assessment = await getAssessment(id);
  if (!assessment) notFound();

  const scopeTypes = assessment.activities.map((activity) => activity.type);
  const archived = Boolean(assessment.archivedAt);
  const sort: Sort = isSort(filters.sort) ? filters.sort : 'SEVERITY';

  const [findingPage, variables, reports, retestQueue, deletedPage, requested] = await Promise.all([
    listFindings({
      assessmentId: id,
      severities: filters.severity ? [filters.severity as (typeof SEVERITIES)[number]] : undefined,
      statuses: filters.status ? [filters.status as (typeof FINDING_STATUSES)[number]] : undefined,
      search: filters.q || undefined,
      awaitingRetest: filters.retest === '1' ? true : undefined,
      sort,
      limit: 300,
    }),
    listVariables(id),
    listReportsForAssessment(id),
    awaitingRetestCount(id),
    listFindings({ assessmentId: id, deleted: true, sort: 'UPDATED', limit: 50 }),
    // An explicitly selected finding is independent of the list, so it loads alongside it;
    // only the "first in the list" default has to wait for the list.
    filters.finding ? getFinding(filters.finding) : null,
  ]);

  const selectedId = filters.finding ?? findingPage.rows[0]?.id;
  const selected =
    requested ?? (!filters.finding && selectedId ? await getFinding(selectedId) : null);

  // Selecting a finding must not silently drop the filters the list was narrowed by.
  const findingLinkQuery = (() => {
    const params = new URLSearchParams();
    if (filters.q) params.set('q', filters.q);
    if (filters.severity) params.set('severity', filters.severity);
    if (filters.status) params.set('status', filters.status);
    if (filters.retest === '1') params.set('retest', '1');
    if (filters.sort) params.set('sort', sort);
    const query = params.toString();
    return query ? `&${query}` : '';
  })();

  return (
    <div className="mx-auto max-w-[1600px] px-6 py-6">
      <header className="mb-4 space-y-3">
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold">{assessment.title}</h1>
            <p className="text-sm text-muted-foreground">
              {assessment.clientOrProjectName} · {assessment.leadAssessor}
            </p>
            <div className="mt-2 flex items-center gap-2">
              {archived ? (
                <span className={`rounded border px-1.5 py-0.5 text-[11px] ${STATUS_CLASSES.ARCHIVED}`}>
                  {STATUS_LABELS.ARCHIVED}
                </span>
              ) : (
                <StatusSelect assessmentId={id} status={assessment.status} />
              )}
              {retestQueue > 0 && (
                <Link
                  href={`/assessments/${id}?retest=1`}
                  className="flex items-center gap-1 rounded border border-cyan-300 bg-cyan-50 px-2 py-1 text-[11px] text-cyan-900 hover:bg-cyan-100"
                >
                  <RotateCcw className="size-3" />
                  {retestQueue} awaiting retest
                </Link>
              )}
            </div>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {!archived && (
              <>
                <ImportTemplateDialog assessmentId={id} />
                <NewFindingButton assessmentId={id} scopeTypes={scopeTypes} />
                <CreateReportButton
                  assessmentId={id}
                  defaultTitle={`${assessment.title} — Report`}
                />
              </>
            )}
            <ArchiveButton
              assessmentId={id}
              archived={archived}
              hasFinalReport={reports.some((report) => report.status === 'FINAL')}
              reportCount={reports.length}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5" data-testid="project-scope">
          <span className="text-xs text-muted-foreground">Scope:</span>
          {assessment.activities.map((activity, index) => (
            <span
              key={activity.id}
              className={`rounded border px-1.5 py-0.5 text-[11px] ${
                index === 0 ? 'border-primary bg-accent' : 'text-muted-foreground'
              }`}
            >
              {`${ASSESSMENT_TYPE_LABELS[activity.type]}${index === 0 ? ' · primary' : ''}`}
            </span>
          ))}
        </div>

        {reports.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-muted-foreground">Reports:</span>
            {reports.map((report) => (
              <Link
                key={report.id}
                href={`/assessments/${id}/reports/${report.id}`}
                className="flex items-center gap-1.5 rounded border px-2 py-1 hover:bg-accent"
              >
                <FileDown className="size-3" />
                {report.title} v{report.version} ({report.status})
              </Link>
            ))}
          </div>
        )}
      </header>

      {archived && (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <Archive className="mt-0.5 size-4 shrink-0" />
          <p>
            <strong>Archived</strong>
            {assessment.archivedAt
              ? ` on ${assessment.archivedAt.toISOString().slice(0, 10)}`
              : ''}
            . Findings are read-only. Reports remain viewable and exportable — reopen the
            project to record anything further.
          </p>
        </div>
      )}

      <div className="space-y-4">
        <RetentionPanel
          assessmentId={id}
          title={assessment.title}
          retentionUntil={assessment.retentionUntil}
          retentionNote={assessment.retentionNote}
          archived={archived}
        />
        <ContactsPanel
          assessmentId={id}
          contacts={assessment.clientContacts}
          readOnly={archived}
        />
        {!archived && <ProjectVariablesPanel assessmentId={id} variables={variables} />}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(320px,420px)_1fr]">
        <aside className="flex max-h-[calc(100vh-16rem)] min-w-0 flex-col rounded-lg border bg-card">
          <form method="GET" className="space-y-2 border-b p-3">
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
              <input
                name="q"
                defaultValue={filters.q ?? ''}
                placeholder="Search findings…"
                className="h-9 w-full rounded-md border border-input bg-transparent pl-8 pr-3 text-sm"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <select
                name="severity"
                defaultValue={filters.severity ?? ''}
                aria-label="Filter by severity"
                className="h-8 min-w-[7.5rem] flex-1 rounded-md border border-input bg-transparent px-2 text-xs"
              >
                <option value="">All severities</option>
                {SEVERITIES.map((severity) => (
                  <option key={severity} value={severity}>
                    {severity}
                  </option>
                ))}
              </select>
              <select
                name="status"
                defaultValue={filters.status ?? ''}
                aria-label="Filter by status"
                className="h-8 min-w-[7.5rem] flex-1 rounded-md border border-input bg-transparent px-2 text-xs"
              >
                <option value="">All statuses</option>
                {FINDING_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {humanize(status)}
                  </option>
                ))}
              </select>
              <select
                name="sort"
                defaultValue={sort}
                aria-label="Sort findings"
                className="h-8 min-w-[7.5rem] flex-1 rounded-md border border-input bg-transparent px-2 text-xs"
              >
                {SORTS.map((option) => (
                  <option key={option} value={option}>
                    {SORT_LABELS[option]}
                  </option>
                ))}
              </select>
              <Button type="submit" size="sm" variant="secondary" className="h-8">
                Apply
              </Button>
              {filters.retest === '1' && <input type="hidden" name="retest" value="1" />}
            </div>
          </form>

          <div className="flex items-center justify-between gap-2 px-3 py-2 text-xs text-muted-foreground">
            <span>
              {findingPage.total} finding{findingPage.total === 1 ? '' : 's'}
              {filters.retest === '1' ? ' awaiting retest' : ''}
              {sort === 'MANUAL' && !archived ? ' · drag to reorder' : ''}
            </span>
            {(filters.q || filters.severity || filters.status || filters.retest || filters.sort) && (
              <Link href={`/assessments/${id}`} className="underline">
                Clear filters
              </Link>
            )}
          </div>

          <FindingList
            assessmentId={id}
            manual={sort === 'MANUAL'}
            readOnly={archived}
            selectedId={selectedId}
            query={findingLinkQuery}
            rows={findingPage.rows.map((finding) => ({
              id: finding.id,
              ref: finding.ref,
              title: finding.title,
              severity: finding.severity,
              status: finding.status,
              cvssScore: finding.cvssScore,
            }))}
          />

          <DeletedFindingsPanel
            assessmentId={id}
            disabled={archived}
            findings={deletedPage.rows.map((finding) => ({
              id: finding.id,
              ref: finding.ref,
              title: finding.title,
              severity: finding.severity,
              deletedAt: finding.deletedAt?.toISOString() ?? null,
            }))}
          />
        </aside>

        <section className="max-h-[calc(100vh-16rem)] min-w-0 overflow-hidden rounded-lg border bg-card">
          {selected ? (
            <FindingEditor
              key={selected.id}
              finding={selected}
              evidence={selected.evidence}
              scopeTypes={scopeTypes}
              readOnly={archived}
            />
          ) : (
            <div className="flex h-full min-h-[400px] flex-col items-center justify-center gap-3 text-center">
              <Plus className="size-8 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">
                Select a finding, or create one to start writing.
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
