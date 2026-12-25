'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { EnumSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { SeverityBadge, StatusBadge } from '@/components/severity-badge';
import { HeaderFooterEditor, type LogoOption } from '@/components/report/header-footer-editor';
import { SectionsEditor } from '@/components/report/sections-editor';
import { setReportFindingsAction, updateReportAction } from '@/lib/actions/reports';
import type { HeaderFooterConfig, SectionsConfig } from '@/lib/validation/report-config';
import type { FindingStatus, Severity } from '@/db/schema/enums';

interface Entry {
  findingId: string;
  ref: string;
  title: string;
  severity: Severity;
  status: FindingStatus;
  severityRank: number;
  included: boolean;
  sortOrder: number;
  evidenceCount: number;
}

interface Props {
  assessmentId: string;
  report: {
    id: string;
    title: string;
    version: string;
    status: 'DRAFT' | 'FINAL';
    executiveSummary: string;
    watermark: string | null;
    distributionNote: string | null;
    sectionsConfig: SectionsConfig;
    headerFooterConfig: HeaderFooterConfig;
  };
  severityCounts: { severity: Severity; count: number }[];
  entries: Entry[];
  logos: LogoOption[];
}

/**
 * Assembles one report: its metadata, its section layout, and its finding list.
 *
 * The inclusion checklist is optimistic — a click updates the screen and the write
 * follows — but the server's rows are re-adopted whenever they change with no write in
 * flight, so a refused write reverts rather than leaving the screen disagreeing with the
 * database.
 */
export function ReportBuilder({
  assessmentId,
  report,
  severityCounts,
  entries,
  logos,
}: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [layoutSaved, setLayoutSaved] = useState(false);
  const [sections, setSections] = useState<SectionsConfig>(report.sectionsConfig);
  const [headerFooter, setHeaderFooter] = useState<HeaderFooterConfig>(report.headerFooterConfig);

  const [meta, setMeta] = useState({
    title: report.title,
    version: report.version,
    status: report.status,
    executiveSummary: report.executiveSummary,
    watermark: report.watermark ?? '',
    distributionNote: report.distributionNote ?? '',
  });

  /**
   * The checklist is optimistic: a click updates `rows` at once and the write follows.
   * `entries` is what the server last rendered, and it is re-adopted whenever it changes
   * while no write is in flight — so the database, not the last click, is what the list
   * ends up showing. Without this the local copy drifted from the row for the rest of
   * the session after any failed or reordered write.
   */
  const [rows, setRows] = useState<Entry[]>(entries);
  const [adopted, setAdopted] = useState<Entry[]>(entries);
  if (!pending && entries !== adopted) {
    setAdopted(entries);
    setRows(entries);
  }

  const includedCount = rows.filter((row) => row.included).length;

  function saveMeta() {
    setError(null);
    startTransition(async () => {
      const result = await updateReportAction({
        id: report.id,
        title: meta.title,
        version: meta.version,
        status: meta.status,
        executiveSummary: meta.executiveSummary,
        watermark: meta.watermark || null,
        distributionNote: meta.distributionNote || null,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    });
  }

  /**
   * The layout of *this* report, not the template it came from. Reports snapshot their
   * sections at creation, so this is the only place an issued document's structure can be
   * changed — deliberately separate from the metadata save, since reordering sections is
   * a different intent from fixing a title.
   */
  function saveLayout() {
    setError(null);
    startTransition(async () => {
      const result = await updateReportAction({
        id: report.id,
        sectionsConfig: sections,
        headerFooterConfig: headerFooter,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setLayoutSaved(true);
      setTimeout(() => setLayoutSaved(false), 2000);
    });
  }

  function persistInclusion(next: Entry[]) {
    setRows(next);
    startTransition(async () => {
      const result = await setReportFindingsAction(
        report.id,
        assessmentId,
        next.map((row) => ({
          findingId: row.findingId,
          included: row.included,
          sortOrder: row.sortOrder,
        })),
      );
      if (result.ok) {
        setError(null);
        return;
      }
      setError(result.error);
      // A refused write is not revalidated by the action, so ask for the server's rows
      // explicitly; the adoption above then reverts the optimistic change.
      router.refresh();
    });
  }

  function toggle(findingId: string) {
    persistInclusion(
      rows.map((row) => (row.findingId === findingId ? { ...row, included: !row.included } : row)),
    );
  }

  function bulk(predicate: (row: Entry) => boolean, included: boolean) {
    persistInclusion(rows.map((row) => (predicate(row) ? { ...row, included } : row)));
  }

  function sortBySeverity() {
    const ordered = [...rows].sort(
      (a, b) => b.severityRank - a.severityRank || a.ref.localeCompare(b.ref),
    );
    persistInclusion(ordered.map((row, index) => ({ ...row, sortOrder: index })));
  }

  function move(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= rows.length) return;
    const next = [...rows];
    const a = next[index];
    const b = next[target];
    if (!a || !b) return;
    next[index] = b;
    next[target] = a;
    persistInclusion(next.map((row, position) => ({ ...row, sortOrder: position })));
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_minmax(340px,420px)]">
      <div className="space-y-4">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Report metadata</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-[1fr_7rem_9rem]">
              <div className="space-y-1.5">
                <Label htmlFor="report-title">Title</Label>
                <Input
                  id="report-title"
                  value={meta.title}
                  onChange={(event) => setMeta({ ...meta, title: event.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="report-version">Version</Label>
                <Input
                  id="report-version"
                  value={meta.version}
                  onChange={(event) => setMeta({ ...meta, version: event.target.value })}
                  placeholder="1.0"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="report-status">Status</Label>
                <EnumSelect
                  id="report-status"
                  value={meta.status}
                  options={['DRAFT', 'FINAL']}
                  format={(status) => status}
                  onChange={(status) => setMeta({ ...meta, status })}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="report-summary">Executive summary (Markdown)</Label>
              <Textarea
                id="report-summary"
                rows={10}
                value={meta.executiveSummary}
                onChange={(event) => setMeta({ ...meta, executiveSummary: event.target.value })}
                placeholder="What was assessed, what was found, and what to do first."
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="report-watermark">Watermark</Label>
                <Input
                  id="report-watermark"
                  value={meta.watermark}
                  onChange={(event) => setMeta({ ...meta, watermark: event.target.value })}
                  placeholder="CONFIDENTIAL — DRAFT"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="report-distribution">Distribution note</Label>
                <Input
                  id="report-distribution"
                  value={meta.distributionNote}
                  onChange={(event) => setMeta({ ...meta, distributionNote: event.target.value })}
                  placeholder="For the named recipients only."
                />
              </div>
            </div>

            {error && (
              <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {error}
              </p>
            )}

            <div className="flex items-center gap-3">
              <Button onClick={saveMeta} disabled={pending}>
                {pending && <Loader2 className="mr-2 size-4 animate-spin" />}
                Save report
              </Button>
              {saved && (
                <span className="flex items-center gap-1.5 text-sm text-emerald-700">
                  <Check className="size-4" /> Saved
                </span>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Layout of this report</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-xs text-muted-foreground">
              Taken from the layout chosen at creation and stored with this report, so it
              is safe to adjust after delivery without touching any other document.
            </p>
            <SectionsEditor sections={sections} onChange={setSections} disabled={pending} />
            <HeaderFooterEditor
              config={headerFooter}
              onChange={setHeaderFooter}
              logos={logos}
              onLogosChanged={() => router.refresh()}
              disabled={pending}
            />
            <div className="flex items-center gap-3">
              <Button variant="secondary" size="sm" onClick={saveLayout} disabled={pending}>
                {pending && <Loader2 className="mr-2 size-4 animate-spin" />}
                Save layout
              </Button>
              {layoutSaved && (
                <span className="flex items-center gap-1.5 text-sm text-emerald-700">
                  <Check className="size-4" /> Saved
                </span>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="space-y-4">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Included findings ({includedCount})</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap gap-1.5 text-xs">
              <button
                type="button"
                className="rounded border px-2 py-1 hover:bg-accent"
                onClick={() => bulk(() => true, true)}
              >
                Include all
              </button>
              <button
                type="button"
                className="rounded border px-2 py-1 hover:bg-accent"
                onClick={() => bulk((row) => row.status === 'CONFIRMED', true)}
              >
                Include confirmed
              </button>
              <button
                type="button"
                className="rounded border px-2 py-1 hover:bg-accent"
                onClick={() => bulk((row) => row.severity === 'INFORMATIONAL', false)}
              >
                Exclude informational
              </button>
              <button
                type="button"
                className="rounded border px-2 py-1 hover:bg-accent"
                onClick={() => bulk((row) => row.status === 'FALSE_POSITIVE', false)}
              >
                Exclude false positives
              </button>
              <button
                type="button"
                className="rounded border px-2 py-1 hover:bg-accent"
                onClick={sortBySeverity}
              >
                Sort by severity
              </button>
            </div>

            <ul className="divide-y rounded-md border">
              {rows.length === 0 && (
                <li className="px-3 py-6 text-center text-sm text-muted-foreground">
                  This report has no findings attached.
                </li>
              )}
              {rows.map((row, index) => (
                <li key={row.findingId} className="flex items-center gap-2 px-2 py-2">
                  <input
                    type="checkbox"
                    className="size-4"
                    checked={row.included}
                    onChange={() => toggle(row.findingId)}
                    aria-label={`Include ${row.ref}`}
                  />
                  <SeverityBadge severity={row.severity} short />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{row.title}</span>
                    <span className="flex items-center gap-1.5">
                      <span className="font-mono text-[11px] text-muted-foreground">{row.ref}</span>
                      <StatusBadge status={row.status} />
                      {row.evidenceCount > 0 && (
                        <span className="text-[11px] text-muted-foreground">
                          {row.evidenceCount} evidence
                        </span>
                      )}
                    </span>
                  </span>
                  <span className="flex flex-col">
                    <button
                      type="button"
                      aria-label={`Move ${row.ref} up`}
                      className="px-1 text-[10px] text-muted-foreground hover:text-foreground"
                      onClick={() => move(index, -1)}
                    >
                      ▲
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${row.ref} down`}
                      className="px-1 text-[10px] text-muted-foreground hover:text-foreground"
                      onClick={() => move(index, 1)}
                    >
                      ▼
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Risk summary preview</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-1.5 text-sm">
              {severityCounts.map((row) => (
                <li key={row.severity} className="flex items-center gap-2">
                  <SeverityBadge severity={row.severity} />
                  <span className="ml-auto tabular-nums">{row.count}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
