'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Loader2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { BundleSummary } from '@/lib/backup/bundle';
import type { RestoreReport } from '@/lib/backup/service';

/**
 * Restore from a bundle. Two steps on purpose: the archive is inspected first and the
 * assessor sees what it holds before anything is written, because a bundle from an
 * unremembered engagement is easy to confuse with the right one.
 */
export function RestorePanel() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [summary, setSummary] = useState<BundleSummary | null>(null);
  const [report, setReport] = useState<RestoreReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function post(target: File, dryRun: boolean) {
    setBusy(true);
    setError(null);
    try {
      const body = new FormData();
      body.set('file', target);
      const response = await fetch(`/api/backup/import${dryRun ? '?dryRun=1' : ''}`, {
        method: 'POST',
        body,
      });
      const payload = (await response.json()) as {
        error?: string;
        summary?: BundleSummary;
        report?: RestoreReport;
      };
      if (!response.ok) {
        setError(payload.error ?? `Request failed (${response.status})`);
        return;
      }
      if (dryRun) setSummary(payload.summary ?? null);
      else {
        setReport(payload.report ?? null);
        setSummary(null);
        setFile(null);
        if (inputRef.current) inputRef.current.value = '';
        router.refresh();
      }
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Request failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="restore-file" className="text-sm">
          Backup archive
        </label>
        <input
          id="restore-file"
          ref={inputRef}
          type="file"
          accept=".zip,application/zip"
          className="text-sm"
          onChange={(event) => {
            const next = event.target.files?.[0] ?? null;
            setFile(next);
            setSummary(null);
            setReport(null);
            setError(null);
            if (next) void post(next, true);
          }}
        />
        {busy && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
      </div>

      {summary && (
        <div className="space-y-3 rounded-md border bg-muted/40 px-3 py-2 text-sm">
          <p className="text-xs text-muted-foreground">
            Exported {summary.exportedAt.slice(0, 10)} by version {summary.appVersion} ·{' '}
            {summary.scope === 'PROJECT' ? 'single project' : 'whole install'}
          </p>
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {[
              ['Projects', summary.projects],
              ['Findings', summary.findings],
              ['Evidence', summary.evidence],
              ['Reports', summary.reports],
              ['Templates', summary.knowledgeBase],
            ].map(([label, value]) => (
              <div key={String(label)}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="font-medium tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            Restoring adds these as new projects. Nothing already here is overwritten or
            replaced, so importing the same bundle twice gives you two copies.
          </p>
          <Button size="sm" disabled={busy || !file} onClick={() => file && void post(file, false)}>
            {busy ? (
              <Loader2 className="mr-1.5 size-3.5 animate-spin" />
            ) : (
              <Upload className="mr-1.5 size-3.5" />
            )}
            Restore this backup
          </Button>
        </div>
      )}

      {report && (
        <div className="space-y-2 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          <p>
            Restored {report.projects} project{report.projects === 1 ? '' : 's'},{' '}
            {report.findings} finding{report.findings === 1 ? '' : 's'}, {report.evidence}{' '}
            evidence file{report.evidence === 1 ? '' : 's'}, {report.reports} report
            {report.reports === 1 ? '' : 's'} and {report.knowledgeBase} template
            {report.knowledgeBase === 1 ? '' : 's'}.
          </p>
          {report.warnings.length > 0 && (
            <details>
              <summary className="cursor-pointer text-xs">
                {report.warnings.length} warning{report.warnings.length === 1 ? '' : 's'}
              </summary>
              <ul className="mt-1 list-disc pl-5 text-xs">
                {report.warnings.slice(0, 20).map((warning, index) => (
                  <li key={index}>{warning}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
