'use client';

import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { EnumSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { humanize } from '@/lib/format';
import {
  blankSection,
  REPEATABLE_SECTIONS,
  SECTION_KINDS,
  SECTION_LABELS,
  SECTION_SOURCES,
} from '@/lib/report/sections';
import type { ReportSection, SectionsConfig } from '@/lib/validation/report-config';

/**
 * Reorders and configures the sections of a report layout.
 *
 * Ordering is done with buttons, not drag-and-drop. A report layout is edited rarely and
 * read carefully, and buttons are keyboard- and screen-reader-native — the accessibility
 * gate would otherwise need a parallel keyboard path built anyway.
 *
 * The labels live in `lib/report/sections.ts` because server components read them too,
 * and a plain object exported from a client module does not survive that boundary.
 */

export function SectionsEditor({
  sections,
  onChange,
  disabled = false,
}: {
  sections: SectionsConfig;
  onChange: (next: SectionsConfig) => void;
  disabled?: boolean;
}) {
  const used = new Set(sections.map((section) => section.kind));
  const addable = SECTION_KINDS.filter((kind) => REPEATABLE_SECTIONS.has(kind) || !used.has(kind));

  function move(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= sections.length) return;
    const next = [...sections];
    const a = next[index];
    const b = next[target];
    if (!a || !b) return;
    next[index] = b;
    next[target] = a;
    onChange(next);
  }

  /** Replaces one section, preserving the discriminated union's narrowing. */
  function patch<T extends ReportSection>(index: number, section: T) {
    onChange(sections.map((current, i) => (i === index ? section : current)));
  }

  return (
    <div className="space-y-2">
      <ol className="space-y-2">
        {sections.map((section, index) => (
          <li key={`${section.kind}-${index}`} className="rounded-md border bg-card">
            <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
              <span className="w-6 text-center text-xs tabular-nums text-muted-foreground">
                {index + 1}
              </span>
              <span className="text-sm font-medium">{SECTION_LABELS[section.kind]}</span>
              <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                {SECTION_SOURCES[section.kind]}
              </span>
              <span className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label={`Move ${SECTION_LABELS[section.kind]} up`}
                  className="rounded border px-1.5 py-1 hover:bg-accent disabled:opacity-40"
                  disabled={disabled || index === 0}
                  onClick={() => move(index, -1)}
                >
                  <ArrowUp className="size-3.5" />
                </button>
                <button
                  type="button"
                  aria-label={`Move ${SECTION_LABELS[section.kind]} down`}
                  className="rounded border px-1.5 py-1 hover:bg-accent disabled:opacity-40"
                  disabled={disabled || index === sections.length - 1}
                  onClick={() => move(index, 1)}
                >
                  <ArrowDown className="size-3.5" />
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${SECTION_LABELS[section.kind]}`}
                  className="rounded border px-1.5 py-1 hover:bg-accent disabled:opacity-40"
                  disabled={disabled || sections.length === 1}
                  onClick={() => onChange(sections.filter((_, i) => i !== index))}
                >
                  <X className="size-3.5" />
                </button>
              </span>
            </div>

            <div className="space-y-2 px-3 py-2">
              <label className="block space-y-1">
                <span className="text-xs text-muted-foreground">Heading</span>
                <Input
                  value={section.title}
                  disabled={disabled}
                  onChange={(event) => patch(index, { ...section, title: event.target.value })}
                />
              </label>

              {section.kind === 'COVER' && (
                <label className="block space-y-1">
                  <span className="text-xs text-muted-foreground">Subtitle</span>
                  <Input
                    value={section.subtitle ?? ''}
                    disabled={disabled}
                    placeholder="External infrastructure and web application testing"
                    onChange={(event) =>
                      patch(index, { ...section, subtitle: event.target.value || undefined })
                    }
                  />
                </label>
              )}

              {section.kind === 'SCOPE_TABLE' && (
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-4"
                    checked={section.includeOutOfScope}
                    disabled={disabled}
                    onChange={(event) =>
                      patch(index, { ...section, includeOutOfScope: event.target.checked })
                    }
                  />
                  List explicitly out-of-scope assets too
                </label>
              )}

              {section.kind === 'RISK_SUMMARY' && (
                <label className="block space-y-1">
                  <span className="text-xs text-muted-foreground">Chart</span>
                  <EnumSelect
                    className="w-48"
                    value={section.chart}
                    options={['BAR', 'MATRIX', 'NONE']}
                    disabled={disabled}
                    format={(chart) =>
                      chart === 'BAR'
                        ? 'Severity bars'
                        : chart === 'MATRIX'
                          ? 'Likelihood × impact matrix'
                          : 'Counts only'
                    }
                    onChange={(chart) => patch(index, { ...section, chart })}
                  />
                </label>
              )}

              {section.kind === 'FINDINGS' && (
                <div className="space-y-2">
                  <label className="block space-y-1">
                    <span className="text-xs text-muted-foreground">Group by</span>
                    <EnumSelect
                      className="w-48"
                      value={section.groupBy}
                      options={['SEVERITY', 'STATUS', 'NONE']}
                      disabled={disabled}
                      format={(value) => (value === 'NONE' ? 'No grouping' : humanize(value))}
                      onChange={(groupBy) => patch(index, { ...section, groupBy })}
                    />
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="size-4"
                      checked={section.includeEvidence}
                      disabled={disabled}
                      onChange={(event) =>
                        patch(index, { ...section, includeEvidence: event.target.checked })
                      }
                    />
                    Show evidence under each finding
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="size-4"
                      checked={section.pageBreakBetweenFindings}
                      disabled={disabled}
                      onChange={(event) =>
                        patch(index, {
                          ...section,
                          pageBreakBetweenFindings: event.target.checked,
                        })
                      }
                    />
                    Start each finding on a new page
                  </label>
                </div>
              )}

              {section.kind === 'CUSTOM_PROSE' && (
                <label className="block space-y-1">
                  <span className="text-xs text-muted-foreground">Body (Markdown)</span>
                  <Textarea
                    rows={5}
                    value={section.body}
                    disabled={disabled}
                    placeholder="Client-specific caveats, assumptions or legal wording."
                    onChange={(event) => patch(index, { ...section, body: event.target.value })}
                  />
                </label>
              )}
            </div>
          </li>
        ))}
      </ol>

      {addable.length > 0 && !disabled && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">Add a section:</span>
          {addable.map((kind) => (
            <button
              key={kind}
              type="button"
              className="flex items-center gap-1 rounded border border-dashed px-2 py-1 text-xs text-muted-foreground hover:bg-accent"
              onClick={() => onChange([...sections, blankSection(kind)])}
            >
              <Plus className="size-3" />
              {SECTION_LABELS[kind]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
