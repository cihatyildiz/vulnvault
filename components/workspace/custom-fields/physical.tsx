'use client';

import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Field, type RendererProps } from './shared';

export function PhysicalFields({ value, onChange }: RendererProps) {
  if (value.kind !== 'PHYSICAL') return null;
  return (
    <>
      <Field label="Site">
        <Input
          value={value.site ?? ''}
          onChange={(event) => onChange({ ...value, site: event.target.value })}
          placeholder="London HQ, 3rd floor"
        />
      </Field>
      <Field label="Control bypassed">
        <Input
          value={value.controlBypassed ?? ''}
          onChange={(event) => onChange({ ...value, controlBypassed: event.target.value })}
          placeholder="Badge reader on the server room door"
        />
      </Field>
      <Field label="Method">
        <Input
          value={value.method ?? ''}
          onChange={(event) => onChange({ ...value, method: event.target.value })}
          placeholder="Tailgating behind a delivery"
        />
      </Field>
      <Field label="Access obtained">
        <Input
          value={value.accessObtained ?? ''}
          onChange={(event) => onChange({ ...value, accessObtained: event.target.value })}
          placeholder="Unescorted access to the comms cabinet"
        />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-4"
          checked={value.witnessed}
          onChange={(event) => onChange({ ...value, witnessed: event.target.checked })}
        />
        Challenged or witnessed by staff
      </label>
      <Field label="Sequence of events">
        <Textarea
          rows={5}
          value={value.stepsToReproduce ?? ''}
          onChange={(event) => onChange({ ...value, stepsToReproduce: event.target.value })}
        />
      </Field>
    </>
  );
}
