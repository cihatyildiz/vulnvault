'use client';

import { Input } from '@/components/ui/input';
import { EnumSelect } from '@/components/ui/native-select';
import { CLOUD_PROVIDERS } from '@/lib/validation/custom-fields';
import { Field, type RendererProps } from './shared';

export function CloudFields({ value, onChange }: RendererProps) {
  if (value.kind !== 'CLOUD') return null;
  return (
    <>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Provider">
          <EnumSelect
            value={value.provider}
            options={CLOUD_PROVIDERS}
            format={(provider) => provider}
            onChange={(provider) => onChange({ ...value, provider })}
          />
        </Field>
        <Field label="Account / subscription">
          <Input
            className="font-mono text-xs"
            value={value.accountOrSubscription ?? ''}
            onChange={(event) => onChange({ ...value, accountOrSubscription: event.target.value })}
          />
        </Field>
        <Field label="Region">
          <Input
            className="font-mono text-xs"
            value={value.region ?? ''}
            onChange={(event) => onChange({ ...value, region: event.target.value })}
            placeholder="eu-west-1"
          />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Service">
          <Input
            value={value.service ?? ''}
            onChange={(event) => onChange({ ...value, service: event.target.value })}
            placeholder="S3"
          />
        </Field>
        <Field label="Benchmark control">
          <Input
            className="font-mono text-xs"
            value={value.benchmarkControl ?? ''}
            onChange={(event) => onChange({ ...value, benchmarkControl: event.target.value })}
            placeholder="CIS 2.1.5"
          />
        </Field>
      </div>
      <Field label="Resource identifier">
        <Input
          className="font-mono text-xs"
          value={value.resourceId ?? ''}
          onChange={(event) => onChange({ ...value, resourceId: event.target.value })}
          placeholder="arn:aws:s3:::acme-payment-exports"
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Current setting">
          <Input
            className="font-mono text-xs"
            value={value.currentSetting ?? ''}
            onChange={(event) => onChange({ ...value, currentSetting: event.target.value })}
            placeholder="BlockPublicAcls: false"
          />
        </Field>
        <Field label="Expected setting">
          <Input
            className="font-mono text-xs"
            value={value.expectedSetting ?? ''}
            onChange={(event) => onChange({ ...value, expectedSetting: event.target.value })}
            placeholder="BlockPublicAcls: true"
          />
        </Field>
      </div>
    </>
  );
}
