import Link from 'next/link';
import { FileStack, Star } from 'lucide-react';
import { ReportTemplateEditor, type TemplateDraft } from '@/components/report/template-editor';
import { SECTION_LABELS } from '@/lib/report/sections';
import { listBrandingAssets } from '@/lib/services/branding';
import { listReportTemplates } from '@/lib/services/reports';
import { ASSESSMENT_TYPE_LABELS } from '@/lib/validation/custom-fields';
import {
  headerFooterConfigSchema,
  sectionsConfigSchema,
} from '@/lib/validation/report-config';

export const dynamic = 'force-dynamic';

/**
 * Report layouts: which sections a report has, in what order, and the page furniture.
 * Editing a layout never changes a report that already exists — each report snapshots its
 * layout at creation, which is the invariant that makes a delivered document trustworthy.
 */
export default async function ReportTemplatesPage({
  searchParams,
}: {
  searchParams: Promise<{ edit?: string }>;
}) {
  const filters = await searchParams;
  const [templates, logos] = await Promise.all([listReportTemplates(), listBrandingAssets()]);

  const editing = filters.edit ? templates.find((row) => row.id === filters.edit) : undefined;
  const draft: TemplateDraft | undefined = editing
    ? {
        id: editing.id,
        name: editing.name,
        assessmentType: editing.assessmentType,
        isDefault: editing.isDefault,
        // Parsed rather than cast: a row written by an older build may predate a field.
        sectionsConfig: sectionsConfigSchema.parse(editing.sectionsConfig),
        headerFooterConfig: headerFooterConfigSchema.parse(editing.headerFooterConfig),
      }
    : undefined;

  return (
    <div className="mx-auto max-w-[1000px] space-y-6 px-6 py-8">
      <div>
        <h1 className="text-xl font-semibold">Report layouts</h1>
        <p className="text-sm text-muted-foreground">
          The sections a new report starts with. An existing report keeps the layout it was
          created with, so changes here affect the next report, not a delivered one.
        </p>
      </div>

      <section aria-labelledby="existing" className="space-y-2">
        <h2 id="existing" className="flex items-center gap-2 text-sm font-medium">
          <FileStack className="size-4" />
          Layouts ({templates.length})
        </h2>
        {templates.length === 0 ? (
          <p className="rounded-lg border border-dashed px-6 py-8 text-center text-sm text-muted-foreground">
            No layouts yet. Create one below, or run <code className="font-mono">npm run db:seed</code>{' '}
            for the standard one.
          </p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {templates.map((template) => {
              const sections = sectionsConfigSchema.parse(template.sectionsConfig);
              const active = template.id === filters.edit;
              return (
                <li key={template.id} className={active ? 'bg-accent' : undefined}>
                  <Link
                    href={active ? '/report-templates' : `/report-templates?edit=${template.id}`}
                    className="block px-3 py-2.5 hover:bg-accent"
                  >
                    <span className="flex flex-wrap items-center gap-2">
                      {template.isDefault && (
                        <Star className="size-3.5 fill-amber-400 text-amber-500" aria-label="Default" />
                      )}
                      <span className="min-w-0 flex-1 truncate font-medium">{template.name}</span>
                      <span className="shrink-0 rounded border px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        {template.assessmentType
                          ? ASSESSMENT_TYPE_LABELS[template.assessmentType]
                          : 'Every activity'}
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {sections.length} sections
                      </span>
                    </span>
                    <span className="mt-1 block truncate text-xs text-muted-foreground">
                      {sections.map((section) => SECTION_LABELS[section.kind]).join(' · ')}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <ReportTemplateEditor
        key={draft?.id ?? 'new'}
        template={draft}
        logos={logos.map((logo) => ({ id: logo.id, label: logo.label }))}
      />
    </div>
  );
}
