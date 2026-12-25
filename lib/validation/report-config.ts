import { z } from 'zod';
import { markdownText, uuidField } from './common';

/**
 * An ordered array of typed sections, not a bag of booleans: assessors need to reorder
 * sections and drop in client-specific prose without a schema change.
 */
const section = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('COVER'),
    title: z.string().trim().max(300),
    subtitle: z.string().trim().max(300).optional(),
  }),
  z.object({ kind: z.literal('TOC'), title: z.string().trim().max(300).default('Contents') }),
  z.object({
    kind: z.literal('EXEC_SUMMARY'),
    title: z.string().trim().max(300).default('Executive Summary'),
  }),
  z.object({
    kind: z.literal('CONTACTS'),
    title: z.string().trim().max(300).default('Contacts and Distribution'),
  }),
  z.object({
    kind: z.literal('SCOPE_TABLE'),
    title: z.string().trim().max(300).default('Scope'),
    includeOutOfScope: z.boolean().default(true),
  }),
  z.object({
    kind: z.literal('METHODOLOGY'),
    title: z.string().trim().max(300).default('Methodology'),
  }),
  z.object({
    kind: z.literal('RISK_SUMMARY'),
    title: z.string().trim().max(300).default('Risk Summary'),
    chart: z.enum(['BAR', 'MATRIX', 'NONE']).default('BAR'),
  }),
  z.object({
    kind: z.literal('FINDINGS'),
    title: z.string().trim().max(300).default('Detailed Findings'),
    includeEvidence: z.boolean().default(true),
    groupBy: z.enum(['SEVERITY', 'STATUS', 'NONE']).default('SEVERITY'),
    pageBreakBetweenFindings: z.boolean().default(true),
  }),
  z.object({
    kind: z.literal('APPENDIX_EVIDENCE'),
    title: z.string().trim().max(300).default('Appendix: Evidence'),
  }),
  z.object({
    kind: z.literal('CUSTOM_PROSE'),
    title: z.string().trim().max(300),
    body: markdownText,
  }),
]);

export const sectionsConfigSchema = z.array(section).min(1).max(50);

export const headerFooterConfigSchema = z.object({
  headerText: z.string().trim().max(300).optional(),
  footerText: z.string().trim().max(300).optional(),
  showPageNumbers: z.boolean().default(true),
  confidentialityLabel: z.string().trim().max(120).default('CONFIDENTIAL'),
  /**
   * A `branding_assets` row, not a filesystem path: only ids this application recorded
   * are servable, so a value here can never point at an arbitrary file. Snapshotted into
   * a report along with the rest of this config, so replacing the logo does not restyle
   * an already-issued document.
   */
  logoAssetId: uuidField.nullish(),
});

export type ReportSection = z.infer<typeof section>;
export type SectionsConfig = z.infer<typeof sectionsConfigSchema>;
export type HeaderFooterConfig = z.infer<typeof headerFooterConfigSchema>;
export type SectionKind = ReportSection['kind'];

/** Default layout for a new pentest-style report. */
export const DEFAULT_SECTIONS: SectionsConfig = [
  { kind: 'COVER', title: 'Security Assessment Report' },
  { kind: 'TOC', title: 'Contents' },
  { kind: 'EXEC_SUMMARY', title: 'Executive Summary' },
  { kind: 'CONTACTS', title: 'Contacts and Distribution' },
  { kind: 'SCOPE_TABLE', title: 'Scope', includeOutOfScope: true },
  { kind: 'METHODOLOGY', title: 'Methodology' },
  { kind: 'RISK_SUMMARY', title: 'Risk Summary', chart: 'BAR' },
  {
    kind: 'FINDINGS',
    title: 'Detailed Findings',
    includeEvidence: true,
    groupBy: 'SEVERITY',
    pageBreakBetweenFindings: true,
  },
];

export const DEFAULT_HEADER_FOOTER: HeaderFooterConfig = {
  showPageNumbers: true,
  confidentialityLabel: 'CONFIDENTIAL',
};
