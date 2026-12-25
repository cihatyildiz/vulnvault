import type { ReportBundle } from '@/lib/services/reports';

/**
 * `<client>_<assessment>_<version>_<date>.<ext>`, reduced to characters that survive a
 * Content-Disposition header and every filesystem without quoting games.
 */
export function exportFileName(bundle: ReportBundle, extension: string): string {
  const parts = [
    bundle.assessment.clientOrProjectName,
    bundle.assessment.title,
    `v${bundle.report.version}`,
    new Date().toISOString().slice(0, 10),
  ];
  const stem = parts
    .map((part) =>
      part
        .normalize('NFKD')
        .replace(/[^A-Za-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40),
    )
    .filter(Boolean)
    .join('_');
  return `${stem || 'report'}.${extension}`;
}
