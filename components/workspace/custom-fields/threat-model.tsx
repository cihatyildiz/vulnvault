'use client';

import { Input } from '@/components/ui/input';
import { EnumSelect } from '@/components/ui/native-select';
import { IMPACT_RATINGS, LIKELIHOODS, STRIDE_CATEGORIES } from '@/lib/validation/custom-fields';
import { Field, MultiCheck, type RendererProps } from './shared';

export function ThreatModelFields({ value, onChange }: RendererProps) {
  if (value.kind !== 'THREAT_MODEL') return null;
  return (
    <>
      <Field label="STRIDE categories" group>
        <MultiCheck
          value={value.stride}
          options={STRIDE_CATEGORIES}
          onChange={(stride) => onChange({ ...value, stride })}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Likelihood">
          <EnumSelect
            value={value.likelihood}
            options={LIKELIHOODS}
            onChange={(likelihood) => onChange({ ...value, likelihood })}
          />
        </Field>
        <Field label="Impact">
          <EnumSelect
            value={value.impactRating}
            options={IMPACT_RATINGS}
            onChange={(impactRating) => onChange({ ...value, impactRating })}
          />
        </Field>
      </div>
      <p className="rounded bg-muted px-2 py-1.5 text-[11px] text-muted-foreground">
        Severity is derived from likelihood × impact. Changing either may require an
        override reason.
      </p>
      <Field label="Mitigation status">
        <EnumSelect
          value={value.mitigationStatus}
          options={['UNMITIGATED', 'PLANNED', 'PARTIAL', 'MITIGATED', 'ACCEPTED']}
          onChange={(mitigationStatus) => onChange({ ...value, mitigationStatus })}
        />
      </Field>
      <Field label="Trust boundary">
        <Input
          value={value.trustBoundary ?? ''}
          onChange={(event) => onChange({ ...value, trustBoundary: event.target.value })}
          placeholder="API tier → settlement worker"
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Threat actor">
          <Input
            value={value.threatActor ?? ''}
            onChange={(event) => onChange({ ...value, threatActor: event.target.value })}
          />
        </Field>
        <Field label="DFD reference">
          <Input
            value={value.dfdReference ?? ''}
            onChange={(event) => onChange({ ...value, dfdReference: event.target.value })}
            placeholder="DFD-2 → DFD-4"
          />
        </Field>
      </div>
    </>
  );
}
