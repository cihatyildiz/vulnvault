'use client';

import { Input } from '@/components/ui/input';
import { EnumSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { SOCIAL_CHANNELS } from '@/lib/validation/custom-fields';
import { Field, type RendererProps } from './shared';

export function SocialFields({ value, onChange }: RendererProps) {
  if (value.kind !== 'SOCIAL') return null;
  const counter = (
    label: string,
    key: 'targeted' | 'delivered' | 'opened' | 'clicked' | 'submittedCredentials' | 'reportedToSecurity',
  ) => (
    <Field label={label}>
      <Input
        type="number"
        min={0}
        value={value[key]}
        onChange={(event) => onChange({ ...value, [key]: Number(event.target.value || 0) })}
      />
    </Field>
  );

  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Campaign">
          <Input
            value={value.campaign ?? ''}
            onChange={(event) => onChange({ ...value, campaign: event.target.value })}
            placeholder="Q3 credential harvest"
          />
        </Field>
        <Field label="Channel">
          <EnumSelect
            value={value.channel}
            options={SOCIAL_CHANNELS}
            onChange={(channel) => onChange({ ...value, channel })}
          />
        </Field>
      </div>
      <Field label="Pretext">
        <Input
          value={value.pretext ?? ''}
          onChange={(event) => onChange({ ...value, pretext: event.target.value })}
          placeholder="Expiring payroll credentials"
        />
      </Field>
      <p className="rounded bg-muted px-2 py-1.5 text-[11px] text-muted-foreground">
        Percentages are derived from these counts in the report, so the reader does not
        have to divide.
      </p>
      <div className="grid grid-cols-3 gap-3">
        {counter('Targeted', 'targeted')}
        {counter('Delivered', 'delivered')}
        {counter('Opened', 'opened')}
        {counter('Clicked', 'clicked')}
        {counter('Submitted creds', 'submittedCredentials')}
        {counter('Reported', 'reportedToSecurity')}
      </div>
      <Field label="Outcome" hint="What the campaign actually obtained">
        <Textarea
          rows={4}
          value={value.outcome ?? ''}
          onChange={(event) => onChange({ ...value, outcome: event.target.value })}
        />
      </Field>
    </>
  );
}
