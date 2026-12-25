'use client';

import { useRef, useState } from 'react';
import { Loader2, Trash2, Upload } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { HeaderFooterConfig } from '@/lib/validation/report-config';

export interface LogoOption {
  id: string;
  label: string;
}

/**
 * Page furniture and the cover logo. The logo is uploaded through a Route Handler
 * (multipart), which re-sniffs the file and stores it under a server-generated path, then
 * referenced here by id — the config never holds a filesystem path.
 */
export function HeaderFooterEditor({
  config,
  onChange,
  logos,
  onLogosChanged,
  disabled = false,
}: {
  config: HeaderFooterConfig;
  onChange: (next: HeaderFooterConfig) => void;
  logos: LogoOption[];
  onLogosChanged?: () => void;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selected = config.logoAssetId ?? '';

  /**
   * The options, with a freshly uploaded logo appended locally.
   *
   * Selecting an id that has no matching `<option>` leaves a `<select>` showing nothing —
   * so relying on the parent's refresh to supply the new row made a successful upload look
   * like it had failed until the round trip finished.
   */
  const [known, setKnown] = useState<LogoOption[]>(logos);
  const [adopted, setAdopted] = useState<LogoOption[]>(logos);
  if (logos !== adopted) {
    setAdopted(logos);
    setKnown(logos);
  }

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    try {
      const body = new FormData();
      body.set('file', file);
      const response = await fetch('/api/branding', { method: 'POST', body });
      const payload = (await response.json()) as {
        error?: string;
        asset?: { id: string; label: string };
      };
      if (!response.ok || !payload.asset) {
        setError(payload.error ?? `Upload failed (${response.status})`);
        return;
      }
      const asset = payload.asset;
      setKnown((current) =>
        current.some((logo) => logo.id === asset.id)
          ? current
          : [{ id: asset.id, label: asset.label }, ...current],
      );
      onChange({ ...config, logoAssetId: asset.id });
      onLogosChanged?.();
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : 'Upload failed');
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  async function remove(id: string) {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/branding/${id}`, { method: 'DELETE' });
      if (!response.ok) {
        const payload = (await response.json()) as { error?: string };
        setError(payload.error ?? 'Delete failed');
        return;
      }
      setKnown((current) => current.filter((logo) => logo.id !== id));
      if (config.logoAssetId === id) onChange({ ...config, logoAssetId: null });
      onLogosChanged?.();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="hf-header" className="text-xs">
            Header text
          </Label>
          <Input
            id="hf-header"
            value={config.headerText ?? ''}
            disabled={disabled}
            placeholder="Defaults to the report title"
            onChange={(event) =>
              onChange({ ...config, headerText: event.target.value || undefined })
            }
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="hf-footer" className="text-xs">
            Footer text
          </Label>
          <Input
            id="hf-footer"
            value={config.footerText ?? ''}
            disabled={disabled}
            placeholder="Your firm or engagement reference"
            onChange={(event) =>
              onChange({ ...config, footerText: event.target.value || undefined })
            }
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="hf-label" className="text-xs">
            Confidentiality label
          </Label>
          <Input
            id="hf-label"
            value={config.confidentialityLabel}
            disabled={disabled}
            onChange={(event) =>
              onChange({ ...config, confidentialityLabel: event.target.value })
            }
          />
        </div>
        <label className="flex items-end gap-2 pb-2 text-sm">
          <input
            type="checkbox"
            className="size-4"
            checked={config.showPageNumbers}
            disabled={disabled}
            onChange={(event) => onChange({ ...config, showPageNumbers: event.target.checked })}
          />
          Print page numbers
        </label>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-xs text-muted-foreground">Cover logo</legend>
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="hf-logo" className="sr-only">
            Cover logo
          </label>
          <select
            id="hf-logo"
            value={selected}
            disabled={disabled || busy}
            onChange={(event) =>
              onChange({ ...config, logoAssetId: event.target.value || null })
            }
            className="h-9 min-w-48 rounded-md border border-input bg-transparent px-2 text-sm"
          >
            <option value="">No logo</option>
            {known.map((logo) => (
              <option key={logo.id} value={logo.id}>
                {logo.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="flex items-center gap-1.5 rounded border px-2 py-1.5 text-xs hover:bg-accent disabled:opacity-50"
            disabled={disabled || busy}
            onClick={() => inputRef.current?.click()}
          >
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
            Upload
          </button>
          <input
            ref={inputRef}
            id="hf-logo-file"
            type="file"
            hidden
            accept="image/png,image/jpeg,image/webp"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void upload(file);
            }}
          />

          {selected && (
            <>
              {/* Plain <img>: the same endpoint the print preview uses, so what is shown
                  here is what the PDF will carry. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`/api/branding/${selected}`}
                alt=""
                className="h-9 w-auto rounded border bg-white object-contain px-1"
              />
              <button
                type="button"
                aria-label="Delete this logo"
                className="rounded border p-1.5 hover:bg-accent disabled:opacity-50"
                disabled={disabled || busy}
                onClick={() => void remove(selected)}
              >
                <Trash2 className="size-3.5 text-destructive" />
              </button>
            </>
          )}
        </div>
        <p className="text-[11px] text-muted-foreground">
          PNG, JPEG or WebP. Re-encoded on upload, which strips embedded metadata. Printed
          on the cover of the PDF and the DOCX; deleting a logo removes the file from disk.
        </p>
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
      </fieldset>
    </div>
  );
}
