'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Archive, ArchiveRestore, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { archiveAssessmentAction, unarchiveAssessmentAction } from '@/lib/actions/assessments';

/**
 * Archive means the engagement is closed: report delivered, nothing further to record.
 * The confirmation says so plainly, and warns when no report has been marked FINAL yet,
 * since archiving without a delivered report is usually a mistake rather than an intent.
 */
export function ArchiveButton({
  assessmentId,
  archived,
  hasFinalReport,
  reportCount,
}: {
  assessmentId: string;
  archived: boolean;
  hasFinalReport: boolean;
  reportCount: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function run() {
    setError(null);

    if (!archived) {
      const warning = hasFinalReport
        ? ''
        : reportCount === 0
          ? '\n\nWarning: this project has no report yet.'
          : '\n\nWarning: no report is marked FINAL yet.';
      const confirmed = confirm(
        'Archive this project?\n\n' +
          'Findings become read-only and the project leaves the active list and the ' +
          'dashboard counts. Its reports stay viewable and exportable.' +
          warning,
      );
      if (!confirmed) return;
    }

    startTransition(async () => {
      const result = archived
        ? await unarchiveAssessmentAction(assessmentId)
        : await archiveAssessmentAction(assessmentId);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      // The action revalidated both routes; navigating fetches the fresh tree.
      if (archived) router.push(`/assessments/${assessmentId}`);
      else router.push('/?view=archived');
    });
  }

  return (
    <div className="flex items-center gap-2">
      <Button variant={archived ? 'default' : 'outline'} size="sm" onClick={run} disabled={pending}>
        {pending ? (
          <Loader2 className="mr-1.5 size-4 animate-spin" />
        ) : archived ? (
          <ArchiveRestore className="mr-1.5 size-4" />
        ) : (
          <Archive className="mr-1.5 size-4" />
        )}
        {archived ? 'Reopen project' : 'Archive project'}
      </Button>
      {error && (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      )}
    </div>
  );
}
