'use client';

import { Input } from '@/components/ui/input';
import { EnumSelect } from '@/components/ui/native-select';
import { EXPLOITABILITY, WIRELESS_ENCRYPTION } from '@/lib/validation/custom-fields';
import { Field, type RendererProps } from './shared';

export function WirelessFields({ value, onChange }: RendererProps) {
  if (value.kind !== 'WIRELESS') return null;
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <Field label="SSID">
          <Input
            className="font-mono text-xs"
            value={value.ssid ?? ''}
            onChange={(event) => onChange({ ...value, ssid: event.target.value })}
          />
        </Field>
        <Field label="BSSID">
          <Input
            className="font-mono text-xs"
            value={value.bssid ?? ''}
            onChange={(event) => onChange({ ...value, bssid: event.target.value })}
            placeholder="00:11:22:33:44:55"
          />
        </Field>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Encryption">
          <EnumSelect
            value={value.encryption}
            options={WIRELESS_ENCRYPTION}
            onChange={(encryption) => onChange({ ...value, encryption })}
          />
        </Field>
        <Field label="Channel">
          <Input
            type="number"
            min={1}
            value={value.channel ?? ''}
            onChange={(event) =>
              onChange({
                ...value,
                channel: event.target.value ? Number(event.target.value) : undefined,
              })
            }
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
      <Field label="Attack used">
        <Input
          value={value.attack ?? ''}
          onChange={(event) => onChange({ ...value, attack: event.target.value })}
          placeholder="PMKID capture and offline crack"
        />
      </Field>
      <Field label="Location">
        <Input
          value={value.location ?? ''}
          onChange={(event) => onChange({ ...value, location: event.target.value })}
          placeholder="Reception, ground floor"
        />
      </Field>
    </>
  );
}
