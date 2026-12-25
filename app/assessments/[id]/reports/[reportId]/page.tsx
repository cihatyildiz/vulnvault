import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, ExternalLink, FileDown } from 'lucide-react';
import { getReportBundle } from '@/lib/services/reports';
import { listBrandingAssets } from '@/lib/services/branding';
import { ReportBuilder } from '@/components/report/report-builder';
import { buttonVariants } from '@/components/ui/button';
import {
  headerFooterConfigSchema,
  sectionsConfigSchema,
} from '@/lib/validation/report-config';

export const dynamic = 'force-dynamic';

/**
 * The report builder: metadata, this report's own section layout, and which findings are
 * included and in what order. The export links go to Route Handlers because a download
 * cannot come from a Server Action, and the live preview is the page the PDF is rendered
 * from — so it, not this builder, is the source of truth for how a report looks.
 */
export default async function ReportBuilderPage({
  params,
}: {
  params: Promise<{ id: string; reportId: string }>;
}) {
  const { id, reportId } = await params;
  const [bundle, logos] = await Promise.all([getReportBundle(reportId), listBrandingAssets()]);
  if (!bundle || bundle.assessment.id !== id) notFound();

  return (
    <div className="mx-auto max-w-[1200px] space-y-6 px-6 py-6">
      <div>
        <h1 className="text-xl font-semibold">{bundle.report.title}</h1>
        <p className="text-sm text-muted-foreground">
          {bundle.assessment.clientOrProjectName} · v{bundle.report.version} ·{' '}
          {bundle.report.status}
        </p>
      </div>

      <header className="flex flex-wrap items-start gap-3">
        <Link
          href={`/assessments/${id}`}
          className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
          Back to findings
        </Link>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <a className={buttonVariants({ variant: "outline", size: "sm" })} href={`/reports/${reportId}/preview`} target="_blank" rel="noreferrer">
              <ExternalLink className="mr-1.5 size-4" />
              Live preview
            </a>
          <a className={buttonVariants({ variant: "outline", size: "sm" })} href={`/api/reports/${reportId}/export-pdf`}>
              <FileDown className="mr-1.5 size-4" />
              PDF
            </a>
          <a className={buttonVariants({ variant: "outline", size: "sm" })} href={`/api/reports/${reportId}/export-docx`}>
              <FileDown className="mr-1.5 size-4" />
              DOCX
            </a>
          <a className={buttonVariants({ variant: "outline", size: "sm" })} href={`/api/reports/${reportId}/export-md`}>
              <FileDown className="mr-1.5 size-4" />
              Markdown
            </a>
        </div>
      </header>

      <ReportBuilder
        assessmentId={id}
        report={{
          id: bundle.report.id,
          title: bundle.report.title,
          version: bundle.report.version,
          status: bundle.report.status,
          executiveSummary: bundle.report.executiveSummary,
          watermark: bundle.report.watermark,
          distributionNote: bundle.report.distributionNote,
          // Parsed rather than cast: a report written by an older build may predate a field.
          sectionsConfig: sectionsConfigSchema.parse(bundle.report.sectionsConfig),
          headerFooterConfig: headerFooterConfigSchema.parse(bundle.report.headerFooterConfig),
        }}
        logos={logos.map((logo) => ({ id: logo.id, label: logo.label }))}
        severityCounts={bundle.severityCounts}
        entries={bundle.entries.map((entry) => ({
          findingId: entry.finding.id,
          ref: entry.finding.ref,
          title: entry.finding.title,
          severity: entry.finding.severity,
          status: entry.finding.status,
          severityRank: entry.finding.severityRank,
          included: entry.included,
          sortOrder: entry.sortOrder,
          evidenceCount: entry.evidence.length,
        }))}
      />
    </div>
  );
}
