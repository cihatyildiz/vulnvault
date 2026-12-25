import Link from 'next/link';
import { Archive, BookOpen, FileText, FolderOpen, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SeverityBadge, StatusBadge } from '@/components/severity-badge';
import { Snippet } from '@/components/search/snippet';
import { globalSearch, SEARCH_KINDS, type SearchKind } from '@/lib/services/search';
import { ASSESSMENT_TYPE_LABELS } from '@/lib/validation/custom-fields';
import { STATUS_CLASSES, STATUS_LABELS } from '@/lib/validation/project-status';
import { ASSESSMENT_TYPES, SEVERITIES } from '@/db/schema/enums';

export const dynamic = 'force-dynamic';

/*
 * Global search. See `lib/services/search.ts` for why findings and templates go through
 * their tsvector columns while projects are matched with ILIKE.
 */

const KIND_LABELS: Record<SearchKind, string> = {
  FINDING: 'Findings',
  TEMPLATE: 'Templates',
  PROJECT: 'Projects',
};

function isKind(value: string): value is SearchKind {
  return (SEARCH_KINDS as readonly string[]).includes(value);
}

/**
 * Global search. Findings and templates hit their tsvector columns; projects are matched
 * by name. Results are grouped by kind rather than interleaved — the three are not
 * comparable on one relevance scale.
 */
export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    kind?: string;
    severity?: string;
    type?: string;
    archived?: string;
  }>;
}) {
  const filters = await searchParams;
  const q = filters.q?.trim() ?? '';
  const kind = filters.kind && isKind(filters.kind) ? filters.kind : null;
  const includeArchived = filters.archived !== '0';

  const results = q
    ? await globalSearch({
        q,
        kinds: kind ? [kind] : [...SEARCH_KINDS],
        severities:
          filters.severity && (SEVERITIES as readonly string[]).includes(filters.severity)
            ? [filters.severity as (typeof SEVERITIES)[number]]
            : undefined,
        types:
          filters.type && (ASSESSMENT_TYPES as readonly string[]).includes(filters.type)
            ? [filters.type as (typeof ASSESSMENT_TYPES)[number]]
            : undefined,
        includeArchived,
      })
    : null;

  return (
    <div className="mx-auto max-w-[1200px] space-y-5 px-6 py-8">
      <div>
        <h1 className="text-xl font-semibold">Search</h1>
        <p className="text-sm text-muted-foreground">
          Findings, knowledge-base templates and projects. Full-text across titles and
          bodies, so &ldquo;stored xss&rdquo; and &ldquo;CWE-89&rdquo; both work.
        </p>
      </div>

      <form method="GET" className="flex flex-wrap items-end gap-2">
        <div className="relative min-w-0 flex-1">
          <label htmlFor="search-q" className="sr-only">
            Search terms
          </label>
          <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <input
            id="search-q"
            name="q"
            defaultValue={q}
            autoFocus
            placeholder="Search everything…"
            className="h-9 w-full rounded-md border border-input bg-transparent pl-8 pr-3 text-sm"
          />
        </div>
        <div>
          <label htmlFor="search-kind" className="sr-only">
            Limit to
          </label>
          <select
            id="search-kind"
            name="kind"
            defaultValue={kind ?? ''}
            className="h-9 rounded-md border border-input bg-transparent px-2 text-sm"
          >
            <option value="">Everything</option>
            {SEARCH_KINDS.map((option) => (
              <option key={option} value={option}>
                {KIND_LABELS[option]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="search-severity" className="sr-only">
            Severity
          </label>
          <select
            id="search-severity"
            name="severity"
            defaultValue={filters.severity ?? ''}
            className="h-9 rounded-md border border-input bg-transparent px-2 text-sm"
          >
            <option value="">Any severity</option>
            {SEVERITIES.map((severity) => (
              <option key={severity} value={severity}>
                {severity}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="search-type" className="sr-only">
            Activity
          </label>
          <select
            id="search-type"
            name="type"
            defaultValue={filters.type ?? ''}
            className="h-9 max-w-52 rounded-md border border-input bg-transparent px-2 text-sm"
          >
            <option value="">Any activity</option>
            {ASSESSMENT_TYPES.map((type) => (
              <option key={type} value={type}>
                {ASSESSMENT_TYPE_LABELS[type]}
              </option>
            ))}
          </select>
        </div>
        <label className="flex h-9 items-center gap-1.5 text-xs text-muted-foreground">
          <input type="checkbox" name="archived" value="0" defaultChecked={!includeArchived} />
          Exclude archived
        </label>
        <Button type="submit" size="sm" className="h-9">
          Search
        </Button>
      </form>

      {!results && (
        <p className="rounded-lg border border-dashed px-6 py-10 text-center text-sm text-muted-foreground">
          Enter a term to search findings, templates and projects.
        </p>
      )}

      {results && results.total === 0 && (
        <p className="rounded-lg border border-dashed px-6 py-10 text-center text-sm text-muted-foreground">
          Nothing matches <strong>{q}</strong>.
        </p>
      )}

      {results && results.projects.length > 0 && (
        <section aria-labelledby="hits-projects" className="space-y-2">
          <h2 id="hits-projects" className="flex items-center gap-2 text-sm font-medium">
            <FolderOpen className="size-4" />
            Projects ({results.projects.length}
            {results.truncated.PROJECT ? '+' : ''})
          </h2>
          <ul className="divide-y rounded-lg border">
            {results.projects.map((hit) => (
              <li key={hit.id}>
                <Link
                  href={`/assessments/${hit.id}`}
                  className="flex flex-wrap items-center gap-2 px-3 py-2.5 hover:bg-accent"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{hit.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {hit.clientOrProjectName} · {hit.leadAssessor} · {hit.findingCount}{' '}
                      finding{hit.findingCount === 1 ? '' : 's'}
                    </span>
                  </span>
                  {hit.archived && <Archive className="size-3.5 text-muted-foreground" />}
                  <span
                    className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium ${STATUS_CLASSES[hit.status]}`}
                  >
                    {STATUS_LABELS[hit.status]}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {results && results.findings.length > 0 && (
        <section aria-labelledby="hits-findings" className="space-y-2">
          <h2 id="hits-findings" className="flex items-center gap-2 text-sm font-medium">
            <FileText className="size-4" />
            Findings ({results.findings.length}
            {results.truncated.FINDING ? '+' : ''})
          </h2>
          <ul className="divide-y rounded-lg border">
            {results.findings.map((hit) => (
              <li key={hit.id}>
                <Link
                  href={`/assessments/${hit.assessmentId}?finding=${hit.id}`}
                  className="block px-3 py-2.5 hover:bg-accent"
                >
                  <span className="flex flex-wrap items-center gap-2">
                    <SeverityBadge severity={hit.severity} short />
                    <span className="min-w-0 flex-1 truncate font-medium">{hit.title}</span>
                    <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                      {hit.ref}
                    </span>
                    <StatusBadge status={hit.status} />
                  </span>
                  <span className="mt-1 block truncate text-xs text-muted-foreground">
                    {hit.assessmentTitle} · {hit.clientOrProjectName}
                    {hit.archived ? ' · archived' : ''}
                    {hit.cweId ? ` · ${hit.cweId}` : ''}
                  </span>
                  <Snippet
                    snippet={hit.snippet}
                    className="mt-1 line-clamp-2 text-xs text-muted-foreground"
                  />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {results && results.templates.length > 0 && (
        <section aria-labelledby="hits-templates" className="space-y-2">
          <h2 id="hits-templates" className="flex items-center gap-2 text-sm font-medium">
            <BookOpen className="size-4" />
            Knowledge base ({results.templates.length}
            {results.truncated.TEMPLATE ? '+' : ''})
          </h2>
          <ul className="divide-y rounded-lg border">
            {results.templates.map((hit) => (
              <li key={hit.id}>
                <Link
                  href={`/knowledge-base?edit=${hit.id}`}
                  className="block px-3 py-2.5 hover:bg-accent"
                >
                  <span className="flex flex-wrap items-center gap-2">
                    <SeverityBadge severity={hit.defaultSeverity} short />
                    <span className="min-w-0 flex-1 truncate font-medium">{hit.title}</span>
                    <span className="shrink-0 rounded border px-1.5 py-0.5 text-[10px] text-muted-foreground">
                      {ASSESSMENT_TYPE_LABELS[hit.assessmentType]}
                    </span>
                    {hit.usageCount > 0 && (
                      <span className="shrink-0 text-[11px] text-muted-foreground">
                        used {hit.usageCount}×
                      </span>
                    )}
                  </span>
                  <Snippet
                    snippet={hit.snippet}
                    className="mt-1 line-clamp-2 text-xs text-muted-foreground"
                  />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
