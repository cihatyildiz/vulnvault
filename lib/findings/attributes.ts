import { humanize } from '@/lib/format';
import { parseCustomFieldsSafe, type FindingCustomFields } from '@/lib/validation/custom-fields';
import type { AssessmentType } from '@/db/schema/enums';

/**
 * One description of a finding's type-specific attributes, consumed by every renderer:
 * the Markdown export, the DOCX export and the HTML print preview.
 *
 * Before this existed the same switch was written three times, so adding a discipline
 * meant editing three files and forgetting one meant an attribute silently vanished
 * from one output format. Now each renderer only decides *how* to draw rows and blocks.
 */
export interface AttributeRow {
  label: string;
  value: string;
  /** Render in a monospace face — hosts, paths, identifiers. */
  mono?: boolean;
}

export interface AttributeBlock {
  title: string;
  /** Markdown. Fenced blocks are already applied where a language is known. */
  markdown: string;
}

export interface FindingAttributes {
  rows: AttributeRow[];
  blocks: AttributeBlock[];
}

function fenced(code: string, language = 'text'): string {
  // Guard against a snippet that itself contains a fence terminator.
  const fence = code.includes('```') ? '````' : '```';
  return `${fence}${language}\n${code.trimEnd()}\n${fence}`;
}

/** Describes the attributes of an already-parsed custom-field payload. */
export function describeAttributes(fields: FindingCustomFields): FindingAttributes {
  const rows: AttributeRow[] = [];
  const blocks: AttributeBlock[] = [];
  const add = (label: string, value: string | number | undefined | null, mono = false) => {
    if (value === undefined || value === null || value === '') return;
    rows.push({ label, value: String(value), mono });
  };

  switch (fields.kind) {
    case 'PENTEST': {
      if (fields.targets.length) add('Affected targets', fields.targets.join(', '), true);
      add('Parameter', fields.parameter, true);
      add('Attack vector', fields.attackVector);
      add('Exploitability', humanize(fields.exploitability));
      if (fields.stepsToReproduce?.trim()) {
        blocks.push({ title: 'Steps to reproduce', markdown: fields.stepsToReproduce.trim() });
      }
      break;
    }

    case 'GRAYBOX_TEST': {
      // Stated in the report: the same finding carries different weight found blind.
      add('Tester access level', humanize(fields.accessLevel));
      if (fields.providedArtifacts.length) {
        add('Artifacts provided', fields.providedArtifacts.map(humanize).join(', '));
      }
      if (fields.targets.length) add('Affected targets', fields.targets.join(', '), true);
      add('Attack vector', fields.attackVector);
      add('Exploitability', humanize(fields.exploitability));
      if (fields.stepsToReproduce?.trim()) {
        blocks.push({ title: 'Steps to reproduce', markdown: fields.stepsToReproduce.trim() });
      }
      break;
    }

    case 'NETWORK': {
      if (fields.hosts.length) add('Affected hosts', fields.hosts.join(', '), true);
      if (fields.port !== undefined) {
        add('Port', `${fields.port}/${fields.protocol.toLowerCase()}`, true);
      } else {
        add('Protocol', fields.protocol);
      }
      add(
        'Service',
        [fields.service, fields.serviceVersion].filter(Boolean).join(' ') || undefined,
        true,
      );
      if (fields.cveIds.length) add('CVE', fields.cveIds.join(', '), true);
      add('Exploitability', humanize(fields.exploitability));
      if (fields.proofCommand?.trim()) {
        blocks.push({ title: 'Proof', markdown: fenced(fields.proofCommand, 'console') });
      }
      break;
    }

    case 'SOCIAL': {
      add('Campaign', fields.campaign);
      add('Channel', humanize(fields.channel));
      add('Pretext', fields.pretext);
      // Rates are what a phishing finding actually reports; percentages are derived so
      // the reader does not have to divide.
      const pct = (part: number, whole: number) =>
        whole > 0 ? ` (${Math.round((part / whole) * 100)}%)` : '';
      if (fields.targeted > 0) {
        add('Targeted', fields.targeted);
        add('Delivered', `${fields.delivered}${pct(fields.delivered, fields.targeted)}`);
        add('Opened', `${fields.opened}${pct(fields.opened, fields.delivered)}`);
        add('Clicked', `${fields.clicked}${pct(fields.clicked, fields.delivered)}`);
        add(
          'Submitted credentials',
          `${fields.submittedCredentials}${pct(fields.submittedCredentials, fields.clicked)}`,
        );
        add(
          'Reported to security',
          `${fields.reportedToSecurity}${pct(fields.reportedToSecurity, fields.delivered)}`,
        );
      }
      if (fields.outcome?.trim()) {
        blocks.push({ title: 'Outcome', markdown: fields.outcome.trim() });
      }
      break;
    }

    case 'MOBILE': {
      add('Platform', fields.platform);
      add('Package', fields.packageName, true);
      add('App version', fields.appVersion, true);
      add('Component', fields.component, true);
      add('Affected surface', humanize(fields.surface));
      add('Exploitability', humanize(fields.exploitability));
      if (fields.stepsToReproduce?.trim()) {
        blocks.push({ title: 'Steps to reproduce', markdown: fields.stepsToReproduce.trim() });
      }
      break;
    }

    case 'WIRELESS': {
      add('SSID', fields.ssid, true);
      add('BSSID', fields.bssid, true);
      add('Encryption', humanize(fields.encryption));
      add('Channel', fields.channel);
      add('Attack', fields.attack);
      add('Location', fields.location);
      add('Exploitability', humanize(fields.exploitability));
      break;
    }

    case 'PHYSICAL': {
      add('Site', fields.site);
      add('Control bypassed', fields.controlBypassed);
      add('Method', fields.method);
      add('Access obtained', fields.accessObtained);
      add('Witnessed by staff', fields.witnessed ? 'Yes' : 'No');
      if (fields.stepsToReproduce?.trim()) {
        blocks.push({ title: 'Sequence of events', markdown: fields.stepsToReproduce.trim() });
      }
      break;
    }

    case 'CLOUD': {
      add('Provider', fields.provider);
      add('Account / subscription', fields.accountOrSubscription, true);
      add('Region', fields.region, true);
      add('Service', fields.service);
      add('Resource', fields.resourceId, true);
      add('Benchmark control', fields.benchmarkControl, true);
      add('Current setting', fields.currentSetting, true);
      add('Expected setting', fields.expectedSetting, true);
      break;
    }

    case 'THREAT_MODEL': {
      add('STRIDE', fields.stride.map(humanize).join(', '));
      add('Likelihood × impact', `${humanize(fields.likelihood)} × ${humanize(fields.impactRating)}`);
      add('Mitigation status', humanize(fields.mitigationStatus));
      add('Threat actor', fields.threatActor);
      add('Trust boundary', fields.trustBoundary);
      add('DFD reference', fields.dfdReference, true);
      break;
    }

    case 'SECURE_CODE_REVIEW': {
      add(
        'Repository',
        fields.repoUrl ? `${fields.repoUrl}${fields.ref ? ` @ ${fields.ref}` : ''}` : undefined,
        true,
      );
      const location = fields.filePath
        ? `${fields.filePath}${fields.lineStart ? `:${fields.lineStart}` : ''}${
            fields.lineEnd ? `-${fields.lineEnd}` : ''
          }`
        : undefined;
      add('Location', location, true);
      if (fields.source || fields.sink) {
        add('Taint flow', `${fields.source ?? '?'} → ${fields.sink ?? '?'}`, true);
      }
      if (fields.codeSnippet?.trim()) {
        blocks.push({
          title: 'Code',
          markdown: fenced(fields.codeSnippet, fields.language ?? 'text'),
        });
      }
      if (fields.dataFlowNotes?.trim()) {
        blocks.push({ title: 'Data flow', markdown: fields.dataFlowNotes.trim() });
      }
      break;
    }

    case 'COMPLIANCE': {
      add(
        'Framework',
        fields.framework === 'OTHER'
          ? (fields.frameworkOther ?? 'Other')
          : fields.framework.replace(/_/g, ' '),
      );
      add(
        'Control',
        `${fields.controlId}${fields.controlTitle ? ` — ${fields.controlTitle}` : ''}`,
        true,
      );
      add('Audit status', humanize(fields.auditStatus));
      if (fields.gapDescription?.trim()) {
        blocks.push({ title: 'Gap', markdown: fields.gapDescription.trim() });
      }
      if (fields.evidenceRequested?.trim()) {
        blocks.push({ title: 'Evidence requested', markdown: fields.evidenceRequested.trim() });
      }
      break;
    }

    case 'CUSTOM': {
      for (const field of fields.fields) add(field.label, field.value);
      break;
    }
  }

  return { rows, blocks };
}

/** Convenience wrapper for a stored row, tolerating legacy payloads. */
export function describeFindingAttributes(
  type: AssessmentType,
  customFields: unknown,
): FindingAttributes {
  return describeAttributes(parseCustomFieldsSafe(type, customFields).data);
}
