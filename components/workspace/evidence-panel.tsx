'use client';

import { useCallback, useRef, useState } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { Loader2, Paperclip, Trash2, Upload } from 'lucide-react';
import type { EvidenceAttachment } from '@/db/schema';

interface Props {
  findingId: string;
  evidence: EvidenceAttachment[];
}

/**
 * Evidence intake. Accepts drag-and-drop *and* clipboard paste, because a screenshot
 * taken during testing is on the clipboard, not on disk — requiring a save-then-upload
 * round trip is the difference between attaching evidence and not bothering.
 *
 * Uploads go through a Route Handler (multipart bodies), not a Server Action, so nothing
 * revalidates the page for us — the panel refreshes the router itself after a change.
 */
export function EvidencePanel({ findingId, evidence }: Props) {
  const router = useRouter();
  const onChanged = router.refresh;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const upload = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      setBusy(true);
      setError(null);
      try {
        for (const file of files) {
          const form = new FormData();
          form.set('file', file);
          form.set('findingId', findingId);
          const response = await fetch('/api/uploads', { method: 'POST', body: form });
          if (!response.ok) {
            const body = (await response.json().catch(() => null)) as { error?: string } | null;
            throw new Error(body?.error ?? `Upload failed (${response.status})`);
          }
        }
        onChanged();
      } catch (uploadError) {
        setError(uploadError instanceof Error ? uploadError.message : 'Upload failed');
      } finally {
        setBusy(false);
      }
    },
    [findingId, onChanged],
  );

  async function remove(id: string) {
    setBusy(true);
    try {
      await fetch(`/api/evidence/${id}`, { method: 'DELETE' });
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className={`space-y-3 rounded-md border-2 border-dashed p-3 transition-colors ${
        dragging ? 'border-primary bg-accent' : 'border-input'
      }`}
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        void upload(Array.from(event.dataTransfer.files));
      }}
      onPaste={(event) => {
        const files = Array.from(event.clipboardData.files);
        if (files.length > 0) {
          event.preventDefault();
          void upload(files);
        }
      }}
      tabIndex={0}
      aria-label="Evidence drop zone — drag files here or paste a screenshot"
    >
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Paperclip className="size-3.5" />
        <span>Drop, paste, or</span>
        <button
          type="button"
          className="underline"
          onClick={() => inputRef.current?.click()}
          disabled={busy}
        >
          choose a file
        </button>
        {busy && <Loader2 className="size-3.5 animate-spin" />}
        <span className="ml-auto">PNG, JPEG, WebP, PDF, TXT · 15 MB max</span>
      </div>

      <input
        ref={inputRef}
        type="file"
        multiple
        hidden
        accept="image/png,image/jpeg,image/webp,application/pdf,text/plain"
        onChange={(event) => {
          void upload(Array.from(event.target.files ?? []));
          event.target.value = '';
        }}
      />

      {error && (
        <p role="alert" className="rounded bg-destructive/10 px-2 py-1 text-xs text-destructive">
          {error}
        </p>
      )}

      {evidence.length > 0 && (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {evidence.map((item) => (
            <li key={item.id} className="group relative overflow-hidden rounded border bg-card">
              {item.mimeType.startsWith('image/') ? (
                <Image
                  src={`/api/uploads/${item.storedPath}`}
                  alt={item.caption ?? item.originalFileName}
                  width={240}
                  height={140}
                  unoptimized
                  className="h-24 w-full object-cover"
                />
              ) : (
                <div className="flex h-24 items-center justify-center bg-muted text-xs text-muted-foreground">
                  <Upload className="mr-1.5 size-3.5" />
                  {item.mimeType}
                </div>
              )}
              <div className="truncate px-2 py-1 text-[11px]" title={item.originalFileName}>
                {item.caption ?? item.originalFileName}
              </div>
              <button
                type="button"
                onClick={() => void remove(item.id)}
                className="absolute right-1 top-1 rounded bg-background/90 p-1 opacity-0 transition-opacity group-hover:opacity-100"
                aria-label={`Delete ${item.originalFileName}`}
              >
                <Trash2 className="size-3.5 text-destructive" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
