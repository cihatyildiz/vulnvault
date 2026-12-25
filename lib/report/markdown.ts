import { markdownTableCell } from '@/lib/markdown';
import { SEVERITY_ORDER } from '@/lib/severity';
import { describeFindingAttributes } from '@/lib/findings/attributes';
import {
  CLIENT_CONTACT_ROLE_LABELS,
  formatContact,
  primaryContact,
} from '@/lib/validation/contacts';
import type { ReportBundle, ReportFindingEntry } from '@/lib/services/reports';
import type { ReportSection } from '@/lib/validation/report-config';

/**
 * Renders a report as a single Markdown document for pasting into Jira or Confluence.
 *
 * Finding bodies are emitted verbatim: they are Markdown the assessor wrote deliberately,
 * and escaping them would break intentional formatting. Values interpolated into tables
 * and headings *are* escaped, because those come from titles, asset names and control
 * IDs that frequently contain pipes, brackets and `{{`.
 */
export function renderReportMarkdown(bundle: ReportBundle): string {
  const { report } = bundle;
  const included = bundle.entries
    .filter((entry) => entry.included)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const out: string[] = [];

  for (const section of report.sectionsConfig) {
    const block = renderSection(section, bundle, included);
    if (block) out.push(block);
  }

  return `${out.join('\n\n')}\n`;
}

function renderSection(
  section: ReportSection,
  bundle: ReportBundle,
  included: ReportFindingEntry[],
): string | null {
  const { report, assessment } = bundle;

  switch (section.kind) {
    case 'COVER': {
      const lines = [
        `# ${markdownTableCell(section.title)}`,
        '',
        `**Client / Project:** ${markdownTableCell(assessment.clientOrProjectName)}  `,
        `**Assessment:** ${markdownTableCell(assessment.title)}  `,
        `**Lead assessor:** ${markdownTableCell(assessment.leadAssessor)}  `,
        `**Report version:** ${markdownTableCell(report.version)} (${report.status})  `,
      ];
      if (assessment.startDate || assessment.endDate) {
        lines.push(
          `**Period:** ${assessment.startDate ?? '—'} → ${assessment.endDate ?? '—'}  `,
        );
      }
      const addressee = primaryContact(assessment.clientContacts);
      if (addressee) {
        lines.push(`**Prepared for:** ${markdownTableCell(formatContact(addressee))}  `);
      }
      if (report.watermark) lines.push('', `> ${markdownTableCell(report.watermark)}`);
      return lines.join('\n');
    }

    case 'TOC':
      // Confluence and Jira build their own tables of contents from headings; emitting a
      // hand-rolled one produces stale anchors after any edit.
      return null;

    case 'EXEC_SUMMARY':
      return report.executiveSummary.trim()
        ? `## ${section.title}\n\n${report.executiveSummary.trim()}`
        : null;

    case 'CONTACTS': {
      const contacts = assessment.clientContacts;
      if (contacts.length === 0) return null;
      return [
        `## ${section.title}`,
        '',
        '| Name | Role | Email | Phone |',
        '| --- | --- | --- | --- |',
        ...contacts.map(
          (contact) =>
            `| ${markdownTableCell(contact.name)}${
              contact.jobTitle ? `, ${markdownTableCell(contact.jobTitle)}` : ''
            } | ${CLIENT_CONTACT_ROLE_LABELS[contact.role]} | ${markdownTableCell(
              contact.email ?? '—',
            )} | ${markdownTableCell(contact.phone ?? '—')} |`,
        ),
      ].join('\n');
    }

    case 'SCOPE_TABLE': {
      const rows = bundle.scopeItems.filter(
        (item) => section.includeOutOfScope || item.inScope,
      );
      if (rows.length === 0) {
        return assessment.scopeSummary?.trim()
          ? `## ${section.title}\n\n${assessment.scopeSummary.trim()}`
          : null;
      }
      const table = [
        '| Asset | Kind | In scope | Notes |',
        '| --- | --- | :-: | --- |',
        ...rows.map(
          (item) =>
            `| ${markdownTableCell(item.asset)} | ${markdownTableCell(item.kind ?? '—')} | ${
              item.inScope ? 'Yes' : 'No'
            } | ${markdownTableCell(item.notes ?? '')} |`,
        ),
      ].join('\n');
      const prose = assessment.scopeSummary?.trim();
      return `## ${section.title}\n\n${prose ? `${prose}\n\n` : ''}${table}`;
    }

    case 'METHODOLOGY':
      return assessment.methodologySummary?.trim()
        ? `## ${section.title}\n\n${assessment.methodologySummary.trim()}`
        : null;

    case 'RISK_SUMMARY': {
      const total = bundle.severityCounts.reduce((sum, row) => sum + row.count, 0);
      const table = [
        '| Severity | Count |',
        '| --- | :-: |',
        ...bundle.severityCounts.map((row) => `| ${row.severity} | ${row.count} |`),
        `| **Total** | **${total}** |`,
      ].join('\n');
      return `## ${section.title}\n\n${table}`;
    }

    case 'FINDINGS': {
      if (included.length === 0) {
        return `## ${section.title}\n\n_No findings included in this report._`;
      }
      const groups = groupEntries(included, section.groupBy);
      const parts: string[] = [`## ${section.title}`];
      for (const [heading, entries] of groups) {
        if (heading) parts.push(`### ${heading}`);
        for (const entry of entries) {
          parts.push(renderFinding(entry, heading ? 4 : 3, section.includeEvidence));
        }
      }
      return parts.join('\n\n');
    }

    case 'APPENDIX_EVIDENCE': {
      const withEvidence = included.filter((entry) => entry.evidence.length > 0);
      if (withEvidence.length === 0) return null;
      const rows = withEvidence.flatMap((entry) =>
        entry.evidence.map(
          (item) =>
            `| ${markdownTableCell(entry.finding.ref)} | ${markdownTableCell(
              item.originalFileName,
            )} | ${markdownTableCell(item.caption ?? '')} | \`${item.sha256.slice(0, 16)}…\` |`,
        ),
      );
      return [
        `## ${section.title}`,
        '',
        '_Image files are exported alongside this document; hashes are listed for integrity._',
        '',
        '| Finding | File | Caption | SHA-256 (truncated) |',
        '| --- | --- | --- | --- |',
        ...rows,
      ].join('\n');
    }

    case 'CUSTOM_PROSE':
      return `## ${section.title}\n\n${section.body.trim()}`;
  }
}

function groupEntries(
  entries: ReportFindingEntry[],
  groupBy: 'SEVERITY' | 'STATUS' | 'NONE',
): [string | null, ReportFindingEntry[]][] {
  if (groupBy === 'NONE') return [[null, entries]];

  if (groupBy === 'SEVERITY') {
    return SEVERITY_ORDER.map(
      (severity) =>
        [severity, entries.filter((entry) => entry.finding.severity === severity)] as [
          string,
          ReportFindingEntry[],
        ],
    ).filter(([, group]) => group.length > 0);
  }

  const byStatus = new Map<string, ReportFindingEntry[]>();
  for (const entry of entries) {
    const list = byStatus.get(entry.finding.status) ?? [];
    list.push(entry);
    byStatus.set(entry.finding.status, list);
  }
  return [...byStatus.entries()];
}

function renderFinding(
  entry: ReportFindingEntry,
  level: number,
  includeEvidence: boolean,
): string {
  const { finding } = entry;
  const hashes = '#'.repeat(Math.min(level, 6));
  const parts: string[] = [
    `${hashes} ${markdownTableCell(finding.ref)} — ${markdownTableCell(finding.title)}`,
    '',
    '| Field | Value |',
    '| --- | --- |',
    `| Severity | **${finding.severity}** |`,
    `| Status | ${finding.status} |`,
  ];

  if (finding.cvssScore) {
    parts.push(
      `| CVSS | ${finding.cvssScore} (v${finding.cvssVersion ?? '?'}) \`${markdownTableCell(
        finding.cvssVector ?? '',
      )}\` |`,
    );
  }
  if (finding.cweId) parts.push(`| CWE | ${markdownTableCell(finding.cweId)} |`);
  if (finding.owner) parts.push(`| Remediation owner | ${markdownTableCell(finding.owner)} |`);
  if (finding.retestOutcome !== 'NOT_RETESTED') {
    parts.push(`| Retest | ${finding.retestOutcome} |`);
  }
  if (finding.severityOverridden && finding.severityOverrideReason) {
    parts.push(
      `| Severity note | ${markdownTableCell(finding.severityOverrideReason)} |`,
    );
  }

  parts.push('', ...renderCustomFields(entry));

  if (finding.description.trim()) {
    parts.push('', '**Description**', '', finding.description.trim());
  }
  if (finding.impact.trim()) {
    parts.push('', '**Impact**', '', finding.impact.trim());
  }
  if (finding.remediation.trim()) {
    parts.push('', '**Remediation**', '', finding.remediation.trim());
  }
  if (finding.retestNotes?.trim()) {
    parts.push('', '**Retest notes**', '', finding.retestNotes.trim());
  }

  if (finding.references.length > 0) {
    parts.push(
      '',
      '**References**',
      '',
      ...finding.references.map((ref) => `- [${markdownTableCell(ref.title)}](${ref.url})`),
    );
  }

  if (includeEvidence && entry.evidence.length > 0) {
    parts.push('', '**Evidence**', '');
    for (const item of entry.evidence) {
      const caption = item.caption ?? item.originalFileName;
      parts.push(
        item.mimeType.startsWith('image/')
          ? `![${markdownTableCell(caption)}](./evidence/${item.storedPath})`
          : `- ${markdownTableCell(caption)} (\`${markdownTableCell(item.originalFileName)}\`)`,
      );
    }
  }

  return parts.join('\n');
}

/**
 * Type-specific attributes come from the shared descriptor, so the Markdown, DOCX and
 * HTML renderers can never drift apart on what a discipline records.
 */
function renderCustomFields(entry: ReportFindingEntry): string[] {
  const { rows, blocks } = describeFindingAttributes(entry.finding.type, entry.finding.customFields);
  const lines: string[] = [];

  for (const row of rows) {
    const value = row.mono ? inlineCode(row.value) : markdownTableCell(row.value);
    lines.push(`**${markdownTableCell(row.label)}:** ${value}`);
  }
  for (const block of blocks) {
    lines.push('', `**${markdownTableCell(block.title)}**`, '', block.markdown);
  }

  return lines;
}

function inlineCode(value: string): string {
  return `\`${value.replace(/\`/g, '‘')}\``;
}
