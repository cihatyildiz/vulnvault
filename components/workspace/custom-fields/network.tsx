'use client';

import { Input } from '@/components/ui/input';
import { EnumSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { EXPLOITABILITY } from '@/lib/validation/custom-fields';
import { Field, LinesInput, type RendererProps } from './shared';

export function NetworkFields({ value, onChange }: RendererProps) {
  if (value.kind !== 'NETWORK') return null;
  return (
    <>
      <Field label="Affected hosts" hint="One per line — hostname, IP or CIDR">
        <LinesInput
          value={value.hosts}
          placeholder="203.0.113.10&#10;203.0.113.0/28"
          onChange={(hosts) => onChange({ ...value, hosts })}
        />
      </Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Port">
          <Input
            type="number"
            min={0}
            max={65535}
            value={value.port ?? ''}
            onChange={(event) =>
              onChange({
                ...value,
                port: event.target.value ? Number(event.target.value) : undefined,
              })
            }
          />
        </Field>
        <Field label="Protocol">
          <EnumSelect
            value={value.protocol}
            options={['TCP', 'UDP', 'ICMP', 'OTHER']}
            format={(protocol) => protocol}
            onChange={(protocol) => onChange({ ...value, protocol })}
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
      <div className="grid grid-cols-2 gap-3">
        <Field label="Service">
          <Input
            value={value.service ?? ''}
            onChange={(event) => onChange({ ...value, service: event.target.value })}
            placeholder="OpenSSH"
          />
        </Field>
        <Field label="Version">
          <Input
            className="font-mono text-xs"
            value={value.serviceVersion ?? ''}
            onChange={(event) => onChange({ ...value, serviceVersion: event.target.value })}
            placeholder="8.2p1"
          />
        </Field>
      </div>
      <Field label="CVE identifiers" hint="One per line — network findings map to CVEs, not CWEs">
        <LinesInput
          value={value.cveIds}
          placeholder="CVE-2024-3094"
          onChange={(cveIds) => onChange({ ...value, cveIds })}
        />
      </Field>
      <Field label="Proof command" hint="Exported inside a fenced console block">
        <Textarea
          rows={4}
          className="font-mono text-xs"
          value={value.proofCommand ?? ''}
          onChange={(event) => onChange({ ...value, proofCommand: event.target.value })}
          placeholder="nmap -sV -p445 203.0.113.10"
        />
      </Field>
    </>
  );
}
