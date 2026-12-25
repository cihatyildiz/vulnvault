'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { FilePlus2, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { createReportAction } from '@/lib/actions/reports';

/**
 * Creates a report and navigates to its builder. The layout is snapshotted at this
 * moment, which is why creating a report is a deliberate action rather than a view.
 */
export function CreateReportButton({
  assessmentId,
  defaultTitle,
}: {
  assessmentId: string;
  defaultTitle: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <Button
      size="sm"
      variant="outline"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await createReportAction({
            assessmentId,
            title: defaultTitle,
            version: '0.1',
          });
          if (result.ok) router.push(`/assessments/${assessmentId}/reports/${result.data.id}`);
        })
      }
    >
      {pending ? (
        <Loader2 className="mr-1.5 size-4 animate-spin" />
      ) : (
        <FilePlus2 className="mr-1.5 size-4" />
      )}
      New report
    </Button>
  );
}
