'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Loader2, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { HeaderFooterEditor, type LogoOption } from '@/components/report/header-footer-editor';
import { SectionsEditor } from '@/components/report/sections-editor';
import {
  deleteReportTemplateAction,
  upsertReportTemplateAction,
} from '@/lib/actions/report-templates';
import { ASSESSMENT_TYPE_LABELS } from '@/lib/validation/custom-fields';
import { ASSESSMENT_TYPES, type AssessmentType } from '@/db/schema/enums';
import {
  DEFAULT_HEADER_FOOTER,
  DEFAULT_SECTIONS,
  type HeaderFooterConfig,
  type SectionsConfig,
} from '@/lib/validation/report-config';

export interface TemplateDraft {
  id?: string;
  name: string;
  assessmentType: AssessmentType | null;
  isDefault: boolean;
  sectionsConfig: SectionsConfig;
  headerFooterConfig: HeaderFooterConfig;
}

export const EMPTY_TEMPLATE: TemplateDraft = {
  name: '',
  assessmentType: null,
  isDefault: false,
  sectionsConfig: DEFAULT_SECTIONS,
  headerFooterConfig: DEFAULT_HEADER_FOOTER,
};

/**
 * Creates or edits a report layout. Editing one never alters a report that has already
 * been created: `reports.sections_config` is a snapshot taken at creation, which is what
 * makes an issued document safe to keep.
 */
export function ReportTemplateEditor({
  template,
  logos,
}: {
  template?: TemplateDraft;
  logos: LogoOption[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [draft, setDraft] = useState<TemplateDraft>(template ?? EMPTY_TEMPLATE);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function save() {
    setError(null);
    startTransition(async () => {
      const result = await upsertReportTemplateAction({
        id: draft.id,
        name: draft.name,
        assessmentType: draft.assessmentType,
        isDefault: draft.isDefault,
        sectionsConfig: draft.sectionsConfig,
        headerFooterConfig: draft.headerFooterConfig,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
      if (!draft.id) {
        setDraft(EMPTY_TEMPLATE);
        router.push('/report-templates');
      }
    });
  }

  function remove() {
    if (!draft.id) return;
    if (!confirm(`Delete the layout "${draft.name}"? Reports already created keep theirs.`)) {
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await deleteReportTemplateAction(draft.id as string);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.push('/report-templates');
    });
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">
          {draft.id ? `Editing “${template?.name ?? draft.name}”` : 'New report layout'}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-[1fr_16rem]">
          <div className="space-y-1.5">
            <Label htmlFor="template-name">Layout name</Label>
            <Input
              id="template-name"
              value={draft.name}
              placeholder="Standard external assessment"
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="template-type">Applies to</Label>
            <select
              id="template-type"
              value={draft.assessmentType ?? ''}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  assessmentType: (event.target.value || null) as AssessmentType | null,
                })
              }
              className="h-9 w-full rounded-md border border-input bg-transparent px-2 text-sm"
            >
              <option value="">Every activity</option>
              {ASSESSMENT_TYPES.map((type) => (
                <option key={type} value={type}>
                  {ASSESSMENT_TYPE_LABELS[type]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4"
            checked={draft.isDefault}
            onChange={(event) => setDraft({ ...draft, isDefault: event.target.checked })}
          />
          Offer this layout first when creating a report
        </label>

        <section className="space-y-2">
          <h3 className="text-sm font-medium">Sections, in order</h3>
          <SectionsEditor
            sections={draft.sectionsConfig}
            onChange={(sectionsConfig) => setDraft({ ...draft, sectionsConfig })}
            disabled={pending}
          />
        </section>

        <section className="space-y-2">
          <h3 className="text-sm font-medium">Page furniture</h3>
          <HeaderFooterEditor
            config={draft.headerFooterConfig}
            onChange={(headerFooterConfig) => setDraft({ ...draft, headerFooterConfig })}
            logos={logos}
            onLogosChanged={() => router.refresh()}
            disabled={pending}
          />
        </section>

        {error && (
          <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={save} disabled={pending || !draft.name.trim()}>
            {pending && <Loader2 className="mr-2 size-4 animate-spin" />}
            {draft.id ? 'Save layout' : 'Create layout'}
          </Button>
          {saved && (
            <span className="flex items-center gap-1.5 text-sm text-emerald-700">
              <Check className="size-4" /> Saved
            </span>
          )}
          {draft.id && (
            <Button variant="ghost" size="sm" onClick={remove} disabled={pending}>
              <Trash2 className="mr-1.5 size-4" />
              Delete
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
