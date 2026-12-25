'use client';

import { EnumSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { GRAYBOX_ACCESS_LEVELS, GRAYBOX_ARTIFACTS } from '@/lib/validation/custom-fields';
import { Field, LinesInput, MultiCheck, type RendererProps } from './shared';

export function GrayboxFields({ value, onChange }: RendererProps) {
  if (value.kind !== 'GRAYBOX_TEST') return null;
  return (
    <>
      <Field
        label="Tester access level"
        hint="Stated in the report — the same finding carries different weight found blind"
      >
        <EnumSelect
          value={value.accessLevel}
          options={GRAYBOX_ACCESS_LEVELS}
          onChange={(accessLevel) => onChange({ ...value, accessLevel })}
        />
      </Field>
      <Field label="Artifacts provided" group>
        <MultiCheck
          value={value.providedArtifacts}
          options={GRAYBOX_ARTIFACTS}
          onChange={(providedArtifacts) => onChange({ ...value, providedArtifacts })}
        />
      </Field>
      <Field label="Affected targets" hint="One per line">
        <LinesInput value={value.targets} onChange={(targets) => onChange({ ...value, targets })} />
      </Field>
      <Field label="Steps to reproduce">
        <Textarea
          rows={6}
          className="font-mono text-xs"
          value={value.stepsToReproduce ?? ''}
          onChange={(event) => onChange({ ...value, stepsToReproduce: event.target.value })}
        />
      </Field>
    </>
  );
}
