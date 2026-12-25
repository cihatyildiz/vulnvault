'use client';

import { Input } from '@/components/ui/input';
import type { RendererProps } from './shared';

export function CustomKvFields({ value, onChange }: RendererProps) {
  if (value.kind !== 'CUSTOM') return null;
  return (
    <div className="space-y-2">
      {value.fields.map((field, index) => (
        <div key={index} className="flex gap-2">
          <Input
            className="w-1/3"
            aria-label={`Attribute ${index + 1} label`}
            placeholder="Label"
            value={field.label}
            onChange={(event) => {
              const fields = [...value.fields];
              fields[index] = { ...field, label: event.target.value };
              onChange({ ...value, fields });
            }}
          />
          <Input
            aria-label={`Attribute ${index + 1} value`}
            placeholder="Value"
            value={field.value}
            onChange={(event) => {
              const fields = [...value.fields];
              fields[index] = { ...field, value: event.target.value };
              onChange({ ...value, fields });
            }}
          />
          <button
            type="button"
            className="rounded border px-2 text-xs text-muted-foreground hover:bg-accent"
            onClick={() =>
              onChange({ ...value, fields: value.fields.filter((_, i) => i !== index) })
            }
          >
            Remove
          </button>
        </div>
      ))}
      <button
        type="button"
        className="rounded border border-dashed px-3 py-1.5 text-xs text-muted-foreground hover:bg-accent"
        onClick={() =>
          onChange({ ...value, fields: [...value.fields, { label: '', value: '', type: 'TEXT' }] })
        }
      >
        Add field
      </button>
    </div>
  );
}
