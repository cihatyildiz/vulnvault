import { notFound } from 'next/navigation';
import { getReportBundle, type ReportBundle, type ReportFindingEntry } from '@/lib/services/reports';
import { MarkdownView } from '@/components/markdown-view';
import { RiskMatrix, SeverityBarChart } from '@/components/report/risk-charts';
import { SEVERITY_ORDER } from '@/lib/severity';
import { parseCustomFieldsSafe } from '@/lib/validation/custom-fields';
import { describeFindingAttributes } from '@/lib/findings/attributes';
import { humanize } from '@/lib/format';
import { CLIENT_CONTACT_ROLE_LABELS, primaryContact } from '@/lib/validation/contacts';
import type { ReportSection } from '@/lib/validation/report-config';
import './print.css';

export const dynamic = 'force-dynamic';

/**
 * Print-optimised report view. Fully server-rendered with no client JavaScript, because
 * PDF export loads this page with scripting disabled (see lib/report/pdf.ts).
 */
export default async function ReportPreviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const bundle = await getReportBundle(id);
  if (!bundle) notFound();

  const included = bundle.entries
    .filter((entry) => entry.included)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  return (
    <div className="report mx-auto max-w-[210mm] bg-white px-8 py-10 print:max-w-none print:px-0 print:py-0">
      {bundle.report.watermark && (
        <div className="report-watermark" aria-hidden>
          {bundle.report.watermark}
        </div>
      )}

      <div className="no-print mb-8 flex flex-wrap items-center gap-2 rounded-lg border bg-neutral-50 px-4 py-3 text-sm">
        <span className="font-medium">Print preview</span>
        <span className="text-neutral-500">
          Use your browser&apos;s print dialog, or download from the report builder.
        </span>
        <a
          className="ml-auto rounded border px-2 py-1 hover:bg-white"
          href={`/api/reports/${id}/export-pdf`}
        >
          PDF
        </a>
        <a className="rounded border px-2 py-1 hover:bg-white" href={`/api/reports/${id}/export-docx`}>
          DOCX
        </a>
        <a className="rounded border px-2 py-1 hover:bg-white" href={`/api/reports/${id}/export-md`}>
          Markdown
        </a>
      </div>

      {bundle.report.sectionsConfig.map((section, index) => (
        <Section key={`${section.kind}-${index}`} section={section} bundle={bundle} included={included} />
      ))}
    </div>
  );
}

function Section({
  section,
  bundle,
  included,
}: {
  section: ReportSection;
  bundle: ReportBundle;
  included: ReportFindingEntry[];
}): React.ReactElement | null {
  const { report, assessment } = bundle;

  switch (section.kind) {
    case 'COVER': {
      const addressee = primaryContact(assessment.clientContacts);
      const logoAssetId = report.headerFooterConfig.logoAssetId;
      return (
        <header className="report-cover">
          {logoAssetId && (
            /* Plain <img>: next/image would rewrite the URL through its optimiser, and
               the PDF renderer loads this page with JavaScript disabled. Served from
               loopback, which is the only origin the export is allowed to fetch. */
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={`/api/branding/${logoAssetId}`}
              alt=""
              className="report-cover-logo mx-auto mb-8 max-h-24 w-auto object-contain"
            />
          )}
          <p className="text-xs uppercase tracking-[0.2em] text-neutral-600">
            {report.headerFooterConfig.confidentialityLabel}
          </p>
          <h1 className="mt-6 text-4xl font-bold">{section.title}</h1>
          {section.subtitle && <p className="mt-2 text-lg text-neutral-600">{section.subtitle}</p>}
          <p className="mt-8 text-xl">{assessment.clientOrProjectName}</p>
          <p className="text-neutral-600">{assessment.title}</p>
          <dl className="mx-auto mt-10 grid w-full max-w-sm grid-cols-2 gap-y-1.5 text-sm">
            <dt className="text-left text-neutral-600">Report version</dt>
            <dd className="text-right">
              {report.version} ({report.status})
            </dd>
            <dt className="text-left text-neutral-600">Lead assessor</dt>
            <dd className="text-right">{assessment.leadAssessor}</dd>
            {(assessment.startDate || assessment.endDate) && (
              <>
                <dt className="text-left text-neutral-600">Testing period</dt>
                <dd className="text-right">
                  {assessment.startDate ?? '—'} → {assessment.endDate ?? '—'}
                </dd>
              </>
            )}
            <dt className="text-left text-neutral-600">Findings included</dt>
            <dd className="text-right">{included.length}</dd>
            {addressee && (
              <>
                <dt className="text-left text-neutral-600">Prepared for</dt>
                {/* One line per fact: a single joined string wrapped badly here. */}
                <dd className="text-right">
                  <span className="block">{addressee.name}</span>
                  {addressee.jobTitle && (
                    <span className="block text-neutral-600">{addressee.jobTitle}</span>
                  )}
                  {addressee.email && (
                    <span className="block text-neutral-600">{addressee.email}</span>
                  )}
                  {addressee.phone && (
                    <span className="block text-neutral-600">{addressee.phone}</span>
                  )}
                </dd>
              </>
            )}
          </dl>
          {report.distributionNote && (
            <p className="mx-auto mt-10 max-w-md text-xs text-neutral-600">
              {report.distributionNote}
            </p>
          )}
        </header>
      );
    }

    case 'TOC':
      return (
        <section className="report-section">
          <h2 className="mb-4 text-2xl font-semibold">{section.title}</h2>
          <ol className="space-y-1 text-sm">
            {report.sectionsConfig
              .filter((entry) => entry.kind !== 'COVER' && entry.kind !== 'TOC')
              .map((entry, index) => (
                <li key={index} className="flex justify-between border-b border-dotted pb-1">
                  <span>{entry.title}</span>
                </li>
              ))}
          </ol>
          {included.length > 0 && (
            <ol className="mt-4 space-y-1 text-sm">
              {included.map((entry) => (
                <li key={entry.finding.id} className="flex justify-between border-b border-dotted pb-1">
                  <span>
                    <span className="font-mono text-xs">{entry.finding.ref}</span>{' '}
                    {entry.finding.title}
                  </span>
                  <span className="text-neutral-600">{entry.finding.severity}</span>
                </li>
              ))}
            </ol>
          )}
        </section>
      );

    case 'EXEC_SUMMARY':
      if (!report.executiveSummary.trim()) return null;
      return (
        <section className="report-section">
          <h2 className="mb-3 text-2xl font-semibold">{section.title}</h2>
          <MarkdownView className="report-prose">{report.executiveSummary}</MarkdownView>
        </section>
      );

    case 'CONTACTS': {
      const contacts = assessment.clientContacts;
      if (contacts.length === 0) return null;
      return (
        <section className="report-section">
          <h2 className="mb-3 text-2xl font-semibold">{section.title}</h2>
          <p className="mb-3 text-sm text-neutral-600">
            This report is issued to the people listed below.
          </p>
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Role</th>
                <th>Email</th>
                <th>Phone</th>
              </tr>
            </thead>
            <tbody>
              {contacts.map((contact) => (
                <tr key={`${contact.name}-${contact.role}`}>
                  <td>
                    {contact.name}
                    {contact.jobTitle ? `, ${contact.jobTitle}` : ''}
                  </td>
                  <td>{CLIENT_CONTACT_ROLE_LABELS[contact.role]}</td>
                  <td className="font-mono text-xs break-all">{contact.email ?? '—'}</td>
                  <td className="font-mono text-xs">{contact.phone ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      );
    }

    case 'SCOPE_TABLE': {
      const rows = bundle.scopeItems.filter((item) => section.includeOutOfScope || item.inScope);
      return (
        <section className="report-section">
          <h2 className="mb-3 text-2xl font-semibold">{section.title}</h2>
          {assessment.scopeSummary?.trim() && (
            <MarkdownView className="report-prose mb-4">{assessment.scopeSummary}</MarkdownView>
          )}
          {rows.length > 0 && (
            <table>
              <thead>
                <tr>
                  <th>Asset</th>
                  <th>Kind</th>
                  <th style={{ width: '4.5rem', textAlign: 'center' }}>In scope</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((item) => (
                  <tr key={item.id}>
                    <td className="font-mono text-xs">{item.asset}</td>
                    <td>{item.kind ?? '—'}</td>
                    <td style={{ textAlign: 'center' }}>{item.inScope ? 'Yes' : 'No'}</td>
                    <td>{item.notes ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      );
    }

    case 'METHODOLOGY':
      if (!assessment.methodologySummary?.trim()) return null;
      return (
        <section className="report-section">
          <h2 className="mb-3 text-2xl font-semibold">{section.title}</h2>
          <MarkdownView className="report-prose">{assessment.methodologySummary}</MarkdownView>
        </section>
      );

    case 'RISK_SUMMARY': {
      const total = bundle.severityCounts.reduce((sum, row) => sum + row.count, 0);
      const threatCells = included.flatMap((entry) => {
        const fields = parseCustomFieldsSafe(entry.finding.type, entry.finding.customFields).data;
        return fields.kind === 'THREAT_MODEL'
          ? [
              {
                likelihood: fields.likelihood,
                impact: fields.impactRating,
                ref: entry.finding.ref,
              },
            ]
          : [];
      });

      return (
        <section className="report-section">
          <h2 className="mb-3 text-2xl font-semibold">{section.title}</h2>
          <p className="mb-4 text-sm">
            {total} finding{total === 1 ? '' : 's'} included in this report.
          </p>
          {section.chart === 'BAR' && <SeverityBarChart counts={bundle.severityCounts} />}
          {section.chart === 'MATRIX' && <RiskMatrix occupied={threatCells} />}
          <table className="mt-5">
            <thead>
              <tr>
                <th>Severity</th>
                <th style={{ width: '5rem', textAlign: 'center' }}>Count</th>
              </tr>
            </thead>
            <tbody>
              {bundle.severityCounts.map((row) => (
                <tr key={row.severity}>
                  <td>{row.severity}</td>
                  <td style={{ textAlign: 'center' }}>{row.count}</td>
                </tr>
              ))}
              <tr>
                <td style={{ fontWeight: 700 }}>Total</td>
                <td style={{ textAlign: 'center', fontWeight: 700 }}>{total}</td>
              </tr>
            </tbody>
          </table>
          {threatCells.length > 0 && section.chart !== 'MATRIX' && (
            <div className="mt-6">
              <h3 className="mb-2 text-base font-semibold">Threat likelihood × impact</h3>
              <RiskMatrix occupied={threatCells} />
            </div>
          )}
        </section>
      );
    }

    case 'FINDINGS': {
      if (included.length === 0) {
        return (
          <section className="report-section">
            <h2 className="mb-3 text-2xl font-semibold">{section.title}</h2>
            <p className="text-sm italic text-neutral-500">
              No findings are included in this report.
            </p>
          </section>
        );
      }

      const groups =
        section.groupBy === 'SEVERITY'
          ? SEVERITY_ORDER.map(
              (severity) =>
                [severity, included.filter((entry) => entry.finding.severity === severity)] as const,
            ).filter(([, entries]) => entries.length > 0)
          : ([[null, included]] as const);

      return (
        <section className="report-section">
          <h2 className="mb-4 text-2xl font-semibold">{section.title}</h2>
          {groups.map(([label, entries]) => (
            <div key={label ?? 'all'}>
              {label && (
                <h3 className="mb-3 mt-6 border-b pb-1 text-lg font-semibold">
                  {label} severity ({entries.length})
                </h3>
              )}
              {entries.map((entry, index) => (
                <FindingBlock
                  key={entry.finding.id}
                  entry={entry}
                  includeEvidence={section.includeEvidence}
                  pageBreak={section.pageBreakBetweenFindings && index > 0}
                />
              ))}
            </div>
          ))}
        </section>
      );
    }

    case 'APPENDIX_EVIDENCE': {
      const rows = included.flatMap((entry) =>
        entry.evidence.map((item) => ({ ref: entry.finding.ref, item })),
      );
      if (rows.length === 0) return null;
      return (
        <section className="report-section">
          <h2 className="mb-3 text-2xl font-semibold">{section.title}</h2>
          <p className="mb-3 text-sm text-neutral-600">
            SHA-256 digests are listed so the artifacts can be verified independently of
            this document.
          </p>
          <table>
            <thead>
              <tr>
                <th>Finding</th>
                <th>File</th>
                <th>Caption</th>
                <th>SHA-256</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ ref, item }) => (
                <tr key={item.id}>
                  <td className="font-mono text-xs">{ref}</td>
                  <td className="text-xs">{item.originalFileName}</td>
                  <td className="text-xs">{item.caption ?? ''}</td>
                  <td className="font-mono text-[7pt] break-all">{item.sha256}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      );
    }

    case 'CUSTOM_PROSE':
      return (
        <section className="report-section">
          <h2 className="mb-3 text-2xl font-semibold">{section.title}</h2>
          <MarkdownView className="report-prose">{section.body}</MarkdownView>
        </section>
      );
  }
}

const SEVERITY_HEADER: Record<string, string> = {
  CRITICAL: 'bg-red-950 text-white',
  HIGH: 'bg-red-700 text-white',
  MEDIUM: 'bg-orange-700 text-white',
  LOW: 'bg-blue-700 text-white',
  INFORMATIONAL: 'bg-neutral-600 text-white',
};

function FindingBlock({
  entry,
  includeEvidence,
  pageBreak,
}: {
  entry: ReportFindingEntry;
  includeEvidence: boolean;
  pageBreak: boolean;
}) {
  const { finding } = entry;
  const attributes = describeFindingAttributes(finding.type, finding.customFields);

  return (
    <article className={`report-finding ${pageBreak ? 'report-finding--page-break' : ''}`}>
      <h4
        className={`flex items-baseline gap-2 rounded-t px-3 py-2 text-base font-semibold ${
          SEVERITY_HEADER[finding.severity] ?? 'bg-neutral-600 text-white'
        }`}
      >
        <span className="font-mono text-sm">{finding.ref}</span>
        <span>{finding.title}</span>
      </h4>

      <table className="mb-3">
        <tbody>
          <tr>
            <th style={{ width: '10rem' }}>Severity</th>
            <td>
              <strong>{finding.severity}</strong>
              {finding.severityOverridden && finding.severityOverrideReason && (
                <span className="text-xs text-neutral-600">
                  {' '}
                  — adjusted: {finding.severityOverrideReason}
                </span>
              )}
            </td>
          </tr>
          <tr>
            <th>Status</th>
            <td>{humanize(finding.status)}</td>
          </tr>
          {finding.cvssScore && (
            <tr>
              <th>CVSS</th>
              <td>
                {finding.cvssScore} (v{finding.cvssVersion}){' '}
                <code className="text-xs">{finding.cvssVector}</code>
              </td>
            </tr>
          )}
          {finding.cweId && (
            <tr>
              <th>CWE</th>
              <td>{finding.cweId}</td>
            </tr>
          )}
          {finding.owner && (
            <tr>
              <th>Remediation owner</th>
              <td>{finding.owner}</td>
            </tr>
          )}
          {finding.retestOutcome !== 'NOT_RETESTED' && (
            <tr>
              <th>Retest</th>
              <td>
                {humanize(finding.retestOutcome)}
                {finding.retestAt ? ` (${finding.retestAt.toISOString().slice(0, 10)})` : ''}
              </td>
            </tr>
          )}
          {attributes.rows.map((row) => (
            <tr key={row.label}>
              <th>{row.label}</th>
              <td className={row.mono ? 'font-mono text-xs break-all' : undefined}>{row.value}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {finding.description.trim() && (
        <Block title="Description">
          <MarkdownView className="report-prose">{finding.description}</MarkdownView>
        </Block>
      )}
      {attributes.blocks.map((block) => (
        <Block key={block.title} title={block.title}>
          <MarkdownView className="report-prose">{block.markdown}</MarkdownView>
        </Block>
      ))}
      {finding.impact.trim() && (
        <Block title="Impact">
          <MarkdownView className="report-prose">{finding.impact}</MarkdownView>
        </Block>
      )}
      {finding.remediation.trim() && (
        <Block title="Remediation">
          <MarkdownView className="report-prose">{finding.remediation}</MarkdownView>
        </Block>
      )}
      {finding.retestNotes?.trim() && (
        <Block title="Retest notes">
          <MarkdownView className="report-prose">{finding.retestNotes}</MarkdownView>
        </Block>
      )}

      {finding.references.length > 0 && (
        <Block title="References">
          <ul className="report-references list-disc pl-5 text-sm">
            {finding.references.map((reference) => (
              <li key={reference.url}>
                <a href={reference.url} rel="noopener noreferrer nofollow">
                  {reference.title}
                </a>
              </li>
            ))}
          </ul>
        </Block>
      )}

      {includeEvidence && entry.evidence.length > 0 && (
        <Block title="Evidence">
          <div className="space-y-3">
            {entry.evidence.map((item) =>
              item.mimeType.startsWith('image/') ? (
                <figure key={item.id} className="report-figure">
                  {/* Served from the local API; PDF export blocks any non-loopback fetch. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/api/uploads/${item.storedPath}`}
                    alt={item.caption ?? item.originalFileName}
                  />
                  <figcaption className="mt-1 text-xs text-neutral-600">
                    {item.caption ?? item.originalFileName}
                  </figcaption>
                </figure>
              ) : (
                <p key={item.id} className="text-sm">
                  {item.caption ?? item.originalFileName}{' '}
                  <span className="text-xs text-neutral-500">({item.mimeType})</span>
                </p>
              ),
            )}
          </div>
        </Block>
      )}
    </article>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mb-3">
      <h5 className="mb-1 text-sm font-semibold uppercase tracking-wide text-neutral-500">
        {title}
      </h5>
      {children}
    </div>
  );
}
