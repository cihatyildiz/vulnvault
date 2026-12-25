import Link from 'next/link';
import { Archive, Database, Download, FileStack, HardDrive } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { RestorePanel } from '@/components/settings/restore-panel';
import { listRetention } from '@/lib/services/retention';
import { cn } from '@/lib/utils';

export const dynamic = 'force-dynamic';

/**
 * Backup and restore. The only supported way to move an engagement to another machine,
 * and the only backup story besides `pg_dump` plus the uploads directory.
 */
export default async function SettingsPage() {
  const rows = await listRetention();
  const totals = rows.reduce(
    (acc, row) => ({
      projects: acc.projects + 1,
      findings: acc.findings + row.findingCount,
      evidence: acc.evidence + row.evidenceCount,
    }),
    { projects: 0, findings: 0, evidence: 0 },
  );

  return (
    <div className="mx-auto max-w-[900px] space-y-6 px-6 py-8">
      <div>
        <h1 className="text-xl font-semibold">Settings</h1>
        <p className="text-sm text-muted-foreground">
          Backup, restore and what this install currently holds.
        </p>
      </div>

      <section aria-labelledby="layouts" className="space-y-2">
        <h2 id="layouts" className="flex items-center gap-2 text-sm font-medium">
          <FileStack className="size-4" />
          Report layouts
        </h2>
        <p className="text-sm text-muted-foreground">
          Which sections a new report starts with, the page furniture, and the cover logo.
        </p>
        <Link
          href="/report-templates"
          className={cn(buttonVariants({ size: 'sm', variant: 'outline' }), 'no-underline')}
        >
          Edit report layouts
        </Link>
      </section>

      <section aria-labelledby="holdings" className="space-y-2">
        <h2 id="holdings" className="flex items-center gap-2 text-sm font-medium">
          <Database className="size-4" />
          What is stored here
        </h2>
        <dl className="grid grid-cols-3 gap-3 rounded-lg border bg-muted/40 px-4 py-3">
          <div>
            <dt className="text-xs text-muted-foreground">Projects</dt>
            <dd className="text-lg font-semibold tabular-nums">{totals.projects}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Findings</dt>
            <dd className="text-lg font-semibold tabular-nums">{totals.findings}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Evidence files</dt>
            <dd className="text-lg font-semibold tabular-nums">{totals.evidence}</dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="export" className="space-y-3">
        <h2 id="export" className="flex items-center gap-2 text-sm font-medium">
          <Download className="size-4" />
          Export a backup
        </h2>
        <p className="text-sm text-muted-foreground">
          A zip holding the project rows, findings, reports and the evidence files. It is
          client-confidential — treat it exactly like a delivered report, and keep it on an
          encrypted disk. The change history and any purge records stay behind, because
          copying them elsewhere would assert events that did not happen there.
        </p>
        <div className="flex flex-wrap gap-2">
          <a
            href="/api/backup/export"
            className={cn(buttonVariants({ size: 'sm' }), 'no-underline')}
            download
          >
            <HardDrive className="mr-1.5 size-4" />
            Whole install
          </a>
          <a
            href="/api/backup/export?evidence=0"
            className={cn(buttonVariants({ size: 'sm', variant: 'outline' }), 'no-underline')}
            download
          >
            Metadata only
          </a>
        </div>

        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">Project</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Findings</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Evidence</th>
                <th scope="col" className="px-3 py-2 font-medium">
                  <span className="sr-only">Export</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-3 py-8 text-center text-muted-foreground">
                    Nothing to export yet.
                  </td>
                </tr>
              )}
              {rows.map(({ assessment, findingCount, evidenceCount }) => (
                <tr key={assessment.id}>
                  <td className="max-w-sm px-3 py-2">
                    <span className="flex items-center gap-1.5">
                      {assessment.archivedAt && (
                        <Archive className="size-3.5 shrink-0 text-muted-foreground" />
                      )}
                      <span className="truncate font-medium" title={assessment.title}>
                        {assessment.title}
                      </span>
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {assessment.clientOrProjectName}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{findingCount}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{evidenceCount}</td>
                  <td className="px-3 py-2 text-right">
                    <a
                      href={`/api/backup/export?assessment=${assessment.id}`}
                      className={cn(
                        buttonVariants({ size: 'sm', variant: 'outline' }),
                        'no-underline',
                      )}
                      download
                    >
                      <Download className="mr-1.5 size-3.5" />
                      Export
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="restore" className="space-y-3">
        <h2 id="restore" className="flex items-center gap-2 text-sm font-medium">
          <Archive className="size-4" />
          Restore a backup
        </h2>
        <RestorePanel />
      </section>
    </div>
  );
}
