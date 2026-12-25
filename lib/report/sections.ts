import type { ReportSection, SectionKind } from '@/lib/validation/report-config';

/*
 * Presentation metadata for report sections.
 *
 * Deliberately not in `components/report/sections-editor.tsx`: that file is `'use client'`,
 * and a plain object exported from a client module reaches a server component as a client
 * reference rather than the object itself. Reading it there yields `undefined` with no
 * error — the report-layout list rendered a row of empty separators until this moved here.
 */

export const SECTION_LABELS: Record<SectionKind, string> = {
  COVER: 'Cover page',
  TOC: 'Table of contents',
  EXEC_SUMMARY: 'Executive summary',
  CONTACTS: 'Contacts and distribution',
  SCOPE_TABLE: 'Scope table',
  METHODOLOGY: 'Methodology',
  RISK_SUMMARY: 'Risk summary',
  FINDINGS: 'Detailed findings',
  APPENDIX_EVIDENCE: 'Appendix: evidence',
  CUSTOM_PROSE: 'Custom prose',
};

/** What each section draws from, so the editor can say why one might render empty. */
export const SECTION_SOURCES: Record<SectionKind, string> = {
  COVER: 'Project, contacts and the title below',
  TOC: 'The sections and findings in this report',
  EXEC_SUMMARY: "The report's executive summary field",
  CONTACTS: "The project's client contacts — omitted when there are none",
  SCOPE_TABLE: 'Scope items and the scope summary',
  METHODOLOGY: "The project's methodology summary",
  RISK_SUMMARY: 'Severity counts across the included findings',
  FINDINGS: 'The included findings, in the builder’s order',
  APPENDIX_EVIDENCE: 'Every evidence file on an included finding',
  CUSTOM_PROSE: 'The Markdown written below',
};

/** Only these can appear more than once; the rest describe a single part of the document. */
export const REPEATABLE_SECTIONS: ReadonlySet<SectionKind> = new Set(['CUSTOM_PROSE']);

export const SECTION_KINDS = Object.keys(SECTION_LABELS) as SectionKind[];

/** A new section of the given kind, with the defaults the schema would apply. */
export function blankSection(kind: SectionKind): ReportSection {
  switch (kind) {
    case 'COVER':
      return { kind, title: 'Security Assessment Report' };
    case 'TOC':
      return { kind, title: 'Contents' };
    case 'EXEC_SUMMARY':
      return { kind, title: 'Executive Summary' };
    case 'CONTACTS':
      return { kind, title: 'Contacts and Distribution' };
    case 'SCOPE_TABLE':
      return { kind, title: 'Scope', includeOutOfScope: true };
    case 'METHODOLOGY':
      return { kind, title: 'Methodology' };
    case 'RISK_SUMMARY':
      return { kind, title: 'Risk Summary', chart: 'BAR' };
    case 'FINDINGS':
      return {
        kind,
        title: 'Detailed Findings',
        includeEvidence: true,
        groupBy: 'SEVERITY',
        pageBreakBetweenFindings: true,
      };
    case 'APPENDIX_EVIDENCE':
      return { kind, title: 'Appendix: Evidence' };
    case 'CUSTOM_PROSE':
      return { kind, title: 'Notes', body: '' };
  }
}
