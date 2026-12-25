import Link from 'next/link';
import { Archive, ShieldAlert, Trash2 } from 'lucide-react';
import { PurgeDialog } from '@/components/retention/purge-dialog';
import { RetentionBadge } from '@/components/retention/retention-badge';
import { formatIsoDate } from '@/lib/format';
import { listPurgeLog, listRetention } from '@/lib/services/retention';
import { STATUS_CLASSES, STATUS_LABELS } from '@/lib/validation/project-status';

export const dynamic = 'force-dynamic';

/**
 * The data-lifecycle view: what is stored, when each engagement's data must be gone, and
 * what has already been purged. Soft-deleted projects are listed too — hidden from the
 * dashboard is not the same as deleted.
 */
export default async function RetentionPage() {
  const [rows, purges] = await Promise.all([listRetention(), listPurgeLog()]);
  const overdue = rows.filter((row) => row.state === 'OVERDUE');
  const stored = rows.filter((row) => row.assessment.deletedAt);

  return (
    <div className="mx-auto max-w-[1600px] space-y-6 px-6 py-8">
      <div>
        <h1 className="text-xl font-semibold">Retention</h1>
        <p className="text-sm text-muted-foreground">
          Every project still stored, with its contractual deletion date. Nothing here
          deletes itself — purge is a deliberate action and leaves a record.
        </p>
      </div>

      {overdue.length > 0 && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900"
        >
          <ShieldAlert className="mt-0.5 size-4 shrink-0" />
          <span>
            <strong>
              {overdue.length} project{overdue.length === 1 ? '' : 's'}
            </strong>{' '}
            {overdue.length === 1 ? 'is' : 'are'} past the retention date and still hold
            client data.
          </span>
        </p>
      )}

      <section aria-labelledby="stored-heading" className="space-y-2">
        <h2 id="stored-heading" className="text-sm font-medium">
          Stored projects ({rows.length})
        </h2>
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">Project</th>
                <th scope="col" className="px-3 py-2 font-medium">Status</th>
                <th scope="col" className="px-3 py-2 font-medium">Delete by</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Findings</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Evidence</th>
                <th scope="col" className="px-3 py-2 font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-muted-foreground">
                    Nothing stored.
                  </td>
                </tr>
              )}
              {rows.map(({ assessment, state, refusal, findingCount, evidenceCount }) => (
                <tr key={assessment.id} className={state === 'OVERDUE' ? 'bg-red-50/40' : undefined}>
                  <td className="max-w-md px-3 py-2">
                    {assessment.deletedAt ? (
                      <span className="block truncate font-medium" title={assessment.title}>
                        {assessment.title}
                      </span>
                    ) : (
                      <Link
                        href={`/assessments/${assessment.id}`}
                        className="block truncate font-medium hover:underline"
                        title={assessment.title}
                      >
                        {assessment.title}
                      </Link>
                    )}
                    <span className="block truncate text-xs text-muted-foreground">
                      {assessment.clientOrProjectName}
                      {assessment.retentionNote ? ` · ${assessment.retentionNote}` : ''}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    {assessment.deletedAt ? (
                      <span className="flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        <Trash2 className="size-3" />
                        Deleted, still stored
                      </span>
                    ) : (
                      <span
                        className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${STATUS_CLASSES[assessment.status]}`}
                      >
                        {assessment.archivedAt && <Archive className="size-3" />}
                        {STATUS_LABELS[assessment.status]}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {assessment.retentionUntil ? (
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className="tabular-nums">{formatIsoDate(assessment.retentionUntil)}</span>
                        <RetentionBadge state={state} retentionUntil={assessment.retentionUntil} />
                      </span>
                    ) : (
                      <span className="text-muted-foreground">Not set</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{findingCount}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{evidenceCount}</td>
                  <td className="px-3 py-2 text-right">
                    {refusal ? (
                      <span className="text-xs text-muted-foreground" title={refusal}>
                        Archive to enable
                      </span>
                    ) : (
                      <PurgeDialog assessmentId={assessment.id} title={assessment.title} />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {stored.length > 0 && (
          <p className="text-xs text-muted-foreground">
            {stored.length} deleted project{stored.length === 1 ? '' : 's'} still{' '}
            {stored.length === 1 ? 'holds' : 'hold'} data. Deleting from the dashboard hides a
            project; only a purge removes it.
          </p>
        )}
      </section>

      <section aria-labelledby="purged-heading" className="space-y-2">
        <h2 id="purged-heading" className="text-sm font-medium">
          Purge record ({purges.length})
        </h2>
        <p className="text-xs text-muted-foreground">
          The retained proof of deletion: what was removed, when, why, and by whom. No other
          trace of a purged project exists.
        </p>
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">Purged</th>
                <th scope="col" className="px-3 py-2 font-medium">Project</th>
                <th scope="col" className="px-3 py-2 font-medium">Reason</th>
                <th scope="col" className="px-3 py-2 font-medium">Removed</th>
                <th scope="col" className="px-3 py-2 font-medium">By</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {purges.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-8 text-center text-muted-foreground">
                    No project has been purged.
                  </td>
                </tr>
              )}
              {purges.map((record) => (
                <tr key={record.id} data-testid="purge-record">
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums">
                    {record.purgedAt.toISOString().slice(0, 10)}
                  </td>
                  <td className="max-w-md px-3 py-2">
                    <span className="block truncate font-medium" title={record.title}>
                      {record.title}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {record.clientOrProjectName}
                      {record.retentionUntil ? ` · was due ${formatIsoDate(record.retentionUntil)}` : ''}
                    </span>
                  </td>
                  <td className="max-w-md px-3 py-2 text-xs">{record.reason}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs tabular-nums">
                    {record.findingCount} findings · {record.evidenceCount} evidence (
                    {record.filesRemoved} files
                    {record.filesMissing > 0 ? `, ${record.filesMissing} already missing` : ''}) ·{' '}
                    {record.reportCount} reports · {record.auditEntryCount} audit rows
                  </td>
                  <td className="px-3 py-2 text-xs">{record.actor}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
