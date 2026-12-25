'use client';

import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Field, type RendererProps } from './shared';

export function CodeReviewFields({ value, onChange }: RendererProps) {
  if (value.kind !== 'SECURE_CODE_REVIEW') return null;
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Repository URL">
          <Input
            value={value.repoUrl ?? ''}
            onChange={(event) => onChange({ ...value, repoUrl: event.target.value })}
          />
        </Field>
        <Field label="Branch or commit">
          <Input
            className="font-mono"
            value={value.ref ?? ''}
            onChange={(event) => onChange({ ...value, ref: event.target.value })}
          />
        </Field>
      </div>
      <Field label="File path">
        <Input
          className="font-mono"
          value={value.filePath ?? ''}
          onChange={(event) => onChange({ ...value, filePath: event.target.value })}
          placeholder="src/coupons/repository.ts"
        />
      </Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Line start">
          <Input
            type="number"
            min={1}
            value={value.lineStart ?? ''}
            onChange={(event) =>
              onChange({
                ...value,
                lineStart: event.target.value ? Number(event.target.value) : undefined,
              })
            }
          />
        </Field>
        <Field label="Line end">
          <Input
            type="number"
            min={1}
            value={value.lineEnd ?? ''}
            onChange={(event) =>
              onChange({
                ...value,
                lineEnd: event.target.value ? Number(event.target.value) : undefined,
              })
            }
          />
        </Field>
        <Field label="Language">
          <Input
            value={value.language ?? ''}
            onChange={(event) => onChange({ ...value, language: event.target.value })}
            placeholder="typescript"
          />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Taint source">
          <Input
            className="font-mono text-xs"
            value={value.source ?? ''}
            onChange={(event) => onChange({ ...value, source: event.target.value })}
            placeholder="req.body.couponCode"
          />
        </Field>
        <Field label="Taint sink">
          <Input
            className="font-mono text-xs"
            value={value.sink ?? ''}
            onChange={(event) => onChange({ ...value, sink: event.target.value })}
            placeholder="db.execute(raw)"
          />
        </Field>
      </div>
      <Field label="Code snippet" hint="Exported inside a fenced block with the language above">
        <Textarea
          rows={6}
          className="font-mono text-xs"
          value={value.codeSnippet ?? ''}
          onChange={(event) => onChange({ ...value, codeSnippet: event.target.value })}
        />
      </Field>
    </>
  );
}
