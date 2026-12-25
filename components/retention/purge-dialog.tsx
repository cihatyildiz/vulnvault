'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Loader2, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { purgeAssessmentAction, purgePreviewAction } from '@/lib/actions/retention';
import type { PurgePreview } from '@/lib/services/retention';

/**
 * The one irreversible action in the application, so it is deliberately slow: the dialog
 * fetches what will be destroyed, requires the project title typed back and a reason for
 * the record, and the server checks both again.
 */
export function PurgeDialog({ assessmentId, title }: { assessmentId: string; title: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [preview, setPreview] = useState<PurgePreview | null>(null);
  const [confirmTitle, setConfirmTitle] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const confirmed = confirmTitle.trim() === title && reason.trim().length >= 3;
  const blocked = preview?.refusal ?? null;

  function load() {
    startTransition(async () => {
      const result = await purgePreviewAction(assessmentId);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setPreview(result.data);
    });
  }

  function reset() {
    setPreview(null);
    setConfirmTitle('');
    setReason('');
    setError(null);
  }

  function purge() {
    setError(null);
    startTransition(async () => {
      const result = await purgeAssessmentAction({ id: assessmentId, confirmTitle, reason });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setOpen(false);
      router.push('/retention');
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) load();
        else reset();
      }}
    >
      <DialogTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="border-red-300 text-red-800 hover:bg-red-50 hover:text-red-900"
          />
        }
      >
        <Trash2 className="mr-1.5 size-4" />
        Delete permanently
      </DialogTrigger>

      <DialogContent className="max-h-[90vh] overflow-y-auto p-6 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Delete this project permanently</DialogTitle>
          <DialogDescription>
            Removes every finding, evidence file, report and audit entry for{' '}
            <strong>{title}</strong>. Only a purge record — title, client, counts and your
            reason — is kept. This cannot be undone.
          </DialogDescription>
        </DialogHeader>

        {!preview && !error && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Checking what this project holds…
          </p>
        )}

        {preview && blocked && (
          <p role="alert" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            {blocked}
          </p>
        )}

        {preview && !blocked && (
          <div className="space-y-4">
            <dl className="grid grid-cols-3 gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Findings</dt>
                <dd className="font-medium tabular-nums">{preview.counts.findings}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Evidence files</dt>
                <dd className="font-medium tabular-nums">{preview.counts.evidence}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Reports</dt>
                <dd className="font-medium tabular-nums">{preview.counts.reports}</dd>
              </div>
            </dl>

            {preview.templatesKept.length > 0 && (
              <div className="rounded-md border px-3 py-2 text-sm">
                <p className="text-xs text-muted-foreground">
                  Knowledge-base templates saved from this project&apos;s findings are kept.
                  They were written from client findings — review them for anything
                  client-specific:
                </p>
                <ul className="mt-1 list-disc pl-5">
                  {preview.templatesKept.map((template) => (
                    <li key={template.id}>
                      <Link href={`/knowledge-base?edit=${template.id}`} className="underline">
                        {template.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="purge-reason">Reason for deletion</Label>
              <Textarea
                id="purge-reason"
                rows={2}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="MSA §12.3 — client data deleted 90 days after report delivery"
              />
              <p className="text-[11px] text-muted-foreground">
                Kept in the purge record as the answer to &ldquo;when and why was our data
                deleted?&rdquo;
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="purge-confirm">
                Type the project title to confirm: <span className="font-mono">{title}</span>
              </Label>
              <Input
                id="purge-confirm"
                value={confirmTitle}
                onChange={(event) => setConfirmTitle(event.target.value)}
                autoComplete="off"
              />
            </div>
          </div>
        )}

        {error && (
          <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            className="bg-red-700 text-white hover:bg-red-800"
            disabled={!preview || Boolean(blocked) || !confirmed || pending}
            onClick={purge}
          >
            {pending && <Loader2 className="mr-2 size-4 animate-spin" />}
            Delete permanently
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
