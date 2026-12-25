'use client';

import { Input } from '@/components/ui/input';
import { EnumSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { COMPLIANCE_FRAMEWORKS } from '@/lib/validation/custom-fields';
import { Field, type RendererProps } from './shared';

export function ComplianceFields({ value, onChange }: RendererProps) {
  if (value.kind !== 'COMPLIANCE') return null;
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Framework">
          <EnumSelect
            value={value.framework}
            options={COMPLIANCE_FRAMEWORKS}
            onChange={(framework) => onChange({ ...value, framework })}
          />
        </Field>
        <Field label="Control ID">
          <Input
            className="font-mono"
            value={value.controlId}
            onChange={(event) => onChange({ ...value, controlId: event.target.value })}
            placeholder="CC6.1"
          />
        </Field>
      </div>
      {value.framework === 'OTHER' && (
        <Field label="Framework name">
          <Input
            value={value.frameworkOther ?? ''}
            onChange={(event) => onChange({ ...value, frameworkOther: event.target.value })}
            placeholder="HIPAA"
          />
        </Field>
      )}
      <Field label="Control title">
        <Input
          value={value.controlTitle ?? ''}
          onChange={(event) => onChange({ ...value, controlTitle: event.target.value })}
        />
      </Field>
      <Field label="Audit status">
        <EnumSelect
          value={value.auditStatus}
          options={['COMPLIANT', 'NON_COMPLIANT', 'COMPENSATING_CONTROL', 'NOT_APPLICABLE']}
          onChange={(auditStatus) => onChange({ ...value, auditStatus })}
        />
      </Field>
      <Field label="Gap description">
        <Textarea
          rows={4}
          value={value.gapDescription ?? ''}
          onChange={(event) => onChange({ ...value, gapDescription: event.target.value })}
        />
      </Field>
      <Field label="Evidence requested">
        <Textarea
          rows={2}
          value={value.evidenceRequested ?? ''}
          onChange={(event) => onChange({ ...value, evidenceRequested: event.target.value })}
        />
      </Field>
    </>
  );
}
