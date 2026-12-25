import { Search } from 'lucide-react';
import { listTemplates } from '@/lib/services/knowledge-base';
import { SeverityBadge } from '@/components/severity-badge';
import { MarkdownView } from '@/components/markdown-view';
import { TemplateEditor } from '@/components/knowledge-base/template-editor';
import { ASSESSMENT_TYPE_LABELS } from '@/lib/validation/custom-fields';
import { ASSESSMENT_TYPES } from '@/db/schema/enums';
import { templatePlaceholders } from '@/lib/services/knowledge-base';
import { Button } from '@/components/ui/button';

export const dynamic = 'force-dynamic';

/**
 * The reusable-writeup library. Templates carry `{{variable}}` placeholders filled from
 * the project's globals on import, so a finding seen on three engagements is written once.
 * `?edit=<id>` opens one in the editor below the list.
 */
export default async function KnowledgeBasePage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; type?: string; edit?: string }>;
}) {
  const filters = await searchParams;
  const { rows, total } = await listTemplates({
    search: filters.q || undefined,
    assessmentType: filters.type ? (filters.type as (typeof ASSESSMENT_TYPES)[number]) : undefined,
    limit: 200,
  });

  const editing = filters.edit ? rows.find((row) => row.id === filters.edit) : undefined;

  return (
    <div className="mx-auto max-w-[1400px] space-y-5 px-6 py-6">
      <header className="flex flex-wrap items-end gap-3">
        <div>
          <h1 className="text-xl font-semibold">Vulnerability knowledge base</h1>
          <p className="text-sm text-muted-foreground">
            Reusable writeups with {'{{variable}}'} placeholders, so a repeat finding is filled
            in rather than retyped.
          </p>
        </div>
        <form method="GET" className="ml-auto flex items-end gap-2">
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
            <input
              name="q"
              defaultValue={filters.q ?? ''}
              placeholder="Search title, body, CWE…"
              className="h-9 w-64 rounded-md border border-input bg-transparent pl-8 pr-3 text-sm"
            />
          </div>
          <select
            name="type"
            defaultValue={filters.type ?? ''}
            aria-label="Filter by activity type"
            className="h-9 rounded-md border border-input bg-transparent px-2 text-sm"
          >
            <option value="">All activities</option>
            {ASSESSMENT_TYPES.map((type) => (
              <option key={type} value={type}>
                {ASSESSMENT_TYPE_LABELS[type]}
              </option>
            ))}
          </select>
          <Button type="submit" variant="secondary" size="sm" className="h-9">
            Filter
          </Button>
        </form>
      </header>

      <TemplateEditor
        key={editing?.id ?? 'new'}
        template={
          editing
            ? {
                id: editing.id,
                title: editing.title,
                assessmentType: editing.assessmentType,
                cweId: editing.cweId,
                defaultSeverity: editing.defaultSeverity,
                defaultCvssVector: editing.defaultCvssVector,
                descriptionTemplate: editing.descriptionTemplate,
                impactTemplate: editing.impactTemplate,
                remediationTemplate: editing.remediationTemplate,
                tags: editing.tags,
                variables: editing.variables,
              }
            : undefined
        }
      />

      <p className="text-sm text-muted-foreground">
        {total} template{total === 1 ? '' : 's'}
      </p>

      <ul className="space-y-3">
        {rows.map((template) => {
          const placeholders = templatePlaceholders(template);
          return (
            <li key={template.id} className="rounded-lg border bg-card">
              <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2.5">
                <SeverityBadge severity={template.defaultSeverity} short />
                <h2 className="min-w-0 flex-1 truncate font-medium">{template.title}</h2>
                <span className="rounded border px-1.5 py-0.5 text-[11px] text-muted-foreground">
                  {ASSESSMENT_TYPE_LABELS[template.assessmentType]}
                </span>
                {template.cweId && (
                  <span className="rounded border px-1.5 py-0.5 text-[11px] text-muted-foreground">
                    {template.cweId}
                  </span>
                )}
                {template.usageCount > 0 && (
                  <span className="text-[11px] text-muted-foreground">
                    used {template.usageCount}×
                  </span>
                )}
                {template.createdFromFindingId && (
                  <span className="rounded border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 text-[11px] text-emerald-900">
                    saved from a finding
                  </span>
                )}
                <a
                  href={`/knowledge-base?edit=${template.id}`}
                  className="rounded border px-2 py-1 text-xs hover:bg-accent"
                >
                  Edit
                </a>
              </div>

              <div className="grid gap-4 px-4 py-3 lg:grid-cols-[2fr_1fr]">
                <div className="min-w-0">
                  <MarkdownView className="prose-sm max-w-none text-sm">
                    {template.descriptionTemplate.slice(0, 700)}
                  </MarkdownView>
                </div>
                <dl className="space-y-2 text-xs">
                  {placeholders.length > 0 && (
                    <div>
                      <dt className="text-muted-foreground">Variables</dt>
                      <dd className="mt-1 flex flex-wrap gap-1">
                        {placeholders.map((name) => {
                          const declared = template.variables.find((v) => v.name === name);
                          return (
                            <span
                              key={name}
                              className={`rounded border px-1.5 py-0.5 font-mono ${
                                declared?.required ? 'border-amber-300 bg-amber-50' : ''
                              }`}
                              title={declared?.description ?? undefined}
                            >
                              {`{{${name}}}`}
                              {declared?.required ? ' *' : ''}
                            </span>
                          );
                        })}
                      </dd>
                    </div>
                  )}
                  {template.tags.length > 0 && (
                    <div>
                      <dt className="text-muted-foreground">Tags</dt>
                      <dd className="mt-1 flex flex-wrap gap-1">
                        {template.tags.map((tag) => (
                          <span key={tag} className="rounded bg-muted px-1.5 py-0.5">
                            {tag}
                          </span>
                        ))}
                      </dd>
                    </div>
                  )}
                </dl>
              </div>
            </li>
          );
        })}
        {rows.length === 0 && (
          <li className="rounded-lg border border-dashed px-6 py-10 text-center text-sm text-muted-foreground">
            No templates match. Run <code className="font-mono">npm run db:seed</code> for a
            starter library.
          </li>
        )}
      </ul>
    </div>
  );
}
