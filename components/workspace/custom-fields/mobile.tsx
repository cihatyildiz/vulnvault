'use client';

import { Input } from '@/components/ui/input';
import { EnumSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { EXPLOITABILITY, MOBILE_PLATFORMS } from '@/lib/validation/custom-fields';
import { Field, type RendererProps } from './shared';

export function MobileFields({ value, onChange }: RendererProps) {
  if (value.kind !== 'MOBILE') return null;
  return (
    <>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Platform">
          <EnumSelect
            value={value.platform}
            options={MOBILE_PLATFORMS}
            onChange={(platform) => onChange({ ...value, platform })}
          />
        </Field>
        <Field label="App version">
          <Input
            className="font-mono text-xs"
            value={value.appVersion ?? ''}
            onChange={(event) => onChange({ ...value, appVersion: event.target.value })}
          />
        </Field>
        <Field label="Exploitability">
          <EnumSelect
            value={value.exploitability}
            options={EXPLOITABILITY}
            onChange={(exploitability) => onChange({ ...value, exploitability })}
          />
        </Field>
      </div>
      <Field label="Package name">
        <Input
          className="font-mono text-xs"
          value={value.packageName ?? ''}
          onChange={(event) => onChange({ ...value, packageName: event.target.value })}
          placeholder="com.acme.payments"
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Component">
          <Input
            className="font-mono text-xs"
            value={value.component ?? ''}
            onChange={(event) => onChange({ ...value, component: event.target.value })}
            placeholder="PaymentActivity"
          />
        </Field>
        <Field label="Affected surface">
          <EnumSelect
            value={value.surface}
            options={['LOCAL_STORAGE', 'TRANSPORT', 'BINARY', 'IPC', 'BACKEND_API', 'OTHER']}
            onChange={(surface) => onChange({ ...value, surface })}
          />
        </Field>
      </div>
      <Field label="Steps to reproduce">
        <Textarea
          rows={5}
          className="font-mono text-xs"
          value={value.stepsToReproduce ?? ''}
          onChange={(event) => onChange({ ...value, stepsToReproduce: event.target.value })}
        />
      </Field>
    </>
  );
}
