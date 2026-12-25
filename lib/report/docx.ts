import {
  AlignmentType,
  Document,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  PageBreak,
  PageNumber,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { markdownToPlainText } from '@/lib/markdown';
import { readStoredUpload } from '@/lib/uploads';
import { SEVERITY_ORDER } from '@/lib/severity';
import { describeFindingAttributes } from '@/lib/findings/attributes';
import {
  CLIENT_CONTACT_ROLE_LABELS,
  formatContact,
  primaryContact,
} from '@/lib/validation/contacts';
import type { Severity } from '@/db/schema/enums';
import type { ReportBundle, ReportFindingEntry } from '@/lib/services/reports';

/**
 * DOCX is the format most clients actually ask for, so it is a first-class export
 * rather than a fallback.
 *
 * Markdown is flattened to plain paragraphs: a faithful Markdown-to-OOXML converter is
 * a project of its own, and a half-working one produces documents that look broken in
 * Word. Paragraph breaks, list bullets and fenced code blocks are preserved; inline
 * emphasis is not.
 */
const SEVERITY_FILL: Record<Severity, string> = {
  CRITICAL: '7F1D1D',
  HIGH: 'B91C1C',
  MEDIUM: 'C2410C',
  LOW: '1D4ED8',
  INFORMATIONAL: '4B5563',
};

/**
 * The cover logo, scaled to a fixed height so a large upload cannot push the title off
 * the page. A missing or unreadable asset yields no paragraph rather than failing the
 * export: losing the deliverable over a decoration would be the wrong trade.
 */
async function coverLogo(logoAssetId: string | null | undefined): Promise<Paragraph[]> {
  if (!logoAssetId) return [];
  try {
    const { getBrandingAsset } = await import('@/lib/services/branding');
    const asset = await getBrandingAsset(logoAssetId);
    if (!asset) return [];
    const { buffer } = await readStoredUpload(asset.storedPath);
    const { width, height } = await imageSize(buffer);
    const displayHeight = 64;
    return [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 400 },
        children: [
          new ImageRun({
            data: buffer,
            type: asset.mimeType === 'image/png' ? 'png' : asset.mimeType === 'image/webp' ? 'png' : 'jpg',
            transformation: {
              height: displayHeight,
              width: Math.round(displayHeight * (width / height)),
            },
          }),
        ],
      }),
    ];
  } catch {
    return [];
  }
}

/** Intrinsic pixel dimensions, so the logo keeps its aspect ratio in the document. */
async function imageSize(buffer: Buffer): Promise<{ width: number; height: number }> {
  const sharp = (await import('sharp')).default;
  const meta = await sharp(buffer).metadata();
  return { width: meta.width ?? 1, height: meta.height ?? 1 };
}

export async function renderReportDocx(bundle: ReportBundle): Promise<Buffer> {
  const { report, assessment } = bundle;
  const included = bundle.entries
    .filter((entry) => entry.included)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const cover: Paragraph[] = [
    new Paragraph({ text: '', spacing: { before: 1200 } }),
    ...(await coverLogo(report.headerFooterConfig.logoAssetId)),
    new Paragraph({
      heading: HeadingLevel.TITLE,
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: report.title, bold: true, size: 56 })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 200 },
      children: [new TextRun({ text: assessment.clientOrProjectName, size: 32 })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 600 },
      children: [
        new TextRun({ text: `Version ${report.version} — ${report.status}`, size: 22 }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: `Lead assessor: ${assessment.leadAssessor}`, size: 22 })],
    }),
  ];

  const addressee = primaryContact(assessment.clientContacts);
  if (addressee) {
    cover.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 200 },
        children: [new TextRun({ text: `Prepared for: ${formatContact(addressee)}`, size: 22 })],
      }),
    );
  }

  if (report.watermark) {
    cover.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 800 },
        children: [
          new TextRun({ text: report.watermark, bold: true, color: 'B91C1C', size: 28 }),
        ],
      }),
    );
  }
  cover.push(new Paragraph({ children: [new PageBreak()] }));

  const body: (Paragraph | Table)[] = [];

  for (const section of report.sectionsConfig) {
    switch (section.kind) {
      case 'COVER':
      case 'TOC':
        break;

      case 'EXEC_SUMMARY':
        if (report.executiveSummary.trim()) {
          body.push(heading(section.title), ...markdownParagraphs(report.executiveSummary));
        }
        break;

      case 'CONTACTS': {
        const contacts = assessment.clientContacts;
        if (contacts.length === 0) break;
        body.push(
          heading(section.title),
          simpleTable(
            ['Name', 'Role', 'Email', 'Phone'],
            contacts.map((contact) => [
              contact.jobTitle ? `${contact.name}, ${contact.jobTitle}` : contact.name,
              CLIENT_CONTACT_ROLE_LABELS[contact.role],
              contact.email ?? '—',
              contact.phone ?? '—',
            ]),
          ),
        );
        break;
      }

      case 'SCOPE_TABLE': {
        const rows = bundle.scopeItems.filter((item) => section.includeOutOfScope || item.inScope);
        body.push(heading(section.title));
        if (assessment.scopeSummary?.trim()) {
          body.push(...markdownParagraphs(assessment.scopeSummary));
        }
        if (rows.length > 0) {
          body.push(
            simpleTable(
              ['Asset', 'Kind', 'In scope', 'Notes'],
              rows.map((item) => [
                item.asset,
                item.kind ?? '—',
                item.inScope ? 'Yes' : 'No',
                item.notes ?? '',
              ]),
            ),
          );
        }
        break;
      }

      case 'METHODOLOGY':
        if (assessment.methodologySummary?.trim()) {
          body.push(heading(section.title), ...markdownParagraphs(assessment.methodologySummary));
        }
        break;

      case 'RISK_SUMMARY': {
        const total = bundle.severityCounts.reduce((sum, row) => sum + row.count, 0);
        body.push(
          heading(section.title),
          simpleTable(
            ['Severity', 'Count'],
            [
              ...bundle.severityCounts.map((row) => [row.severity, String(row.count)]),
              ['Total', String(total)],
            ],
          ),
        );
        break;
      }

      case 'FINDINGS': {
        body.push(heading(section.title));
        if (included.length === 0) {
          body.push(new Paragraph({ text: 'No findings included in this report.' }));
          break;
        }
        const groups =
          section.groupBy === 'SEVERITY'
            ? SEVERITY_ORDER.map(
                (severity) =>
                  [severity, included.filter((e) => e.finding.severity === severity)] as const,
              ).filter(([, group]) => group.length > 0)
            : ([[null, included]] as const);

        for (const [groupLabel, entries] of groups) {
          if (groupLabel) {
            body.push(
              new Paragraph({
                heading: HeadingLevel.HEADING_2,
                children: [new TextRun({ text: `${groupLabel} severity`, bold: true })],
              }),
            );
          }
          for (const [index, entry] of entries.entries()) {
            body.push(...(await findingBlock(entry, section.includeEvidence)));
            const isLast = index === entries.length - 1;
            if (section.pageBreakBetweenFindings && !isLast) {
              body.push(new Paragraph({ children: [new PageBreak()] }));
            }
          }
        }
        break;
      }

      case 'APPENDIX_EVIDENCE': {
        const rows = included.flatMap((entry) =>
          entry.evidence.map((item) => [
            entry.finding.ref,
            item.originalFileName,
            item.caption ?? '',
            item.sha256.slice(0, 16),
          ]),
        );
        if (rows.length > 0) {
          body.push(
            heading(section.title),
            simpleTable(['Finding', 'File', 'Caption', 'SHA-256 (truncated)'], rows),
          );
        }
        break;
      }

      case 'CUSTOM_PROSE':
        body.push(heading(section.title), ...markdownParagraphs(section.body));
        break;
    }
  }

  const doc = new Document({
    creator: 'VulnVault',
    title: report.title,
    description: `${assessment.clientOrProjectName} — ${assessment.title}`,
    sections: [
      { properties: {}, children: cover },
      {
        properties: {},
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: report.headerFooterConfig.confidentialityLabel,
                    size: 16,
                    color: '666666',
                  }),
                ],
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({ text: 'Page ', size: 16, color: '666666' }),
                  new TextRun({ children: [PageNumber.CURRENT], size: 16, color: '666666' }),
                  new TextRun({ text: ' of ', size: 16, color: '666666' }),
                  new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 16, color: '666666' }),
                ],
              }),
            ],
          }),
        },
        children: body,
      },
    ],
  });

  return Packer.toBuffer(doc);
}

async function findingBlock(
  entry: ReportFindingEntry,
  includeEvidence: boolean,
): Promise<(Paragraph | Table)[]> {
  const { finding } = entry;
  const out: (Paragraph | Table)[] = [
    new Paragraph({
      heading: HeadingLevel.HEADING_3,
      shading: { type: ShadingType.CLEAR, fill: SEVERITY_FILL[finding.severity] },
      children: [
        new TextRun({
          text: `  ${finding.ref} — ${finding.title}  `,
          bold: true,
          color: 'FFFFFF',
        }),
      ],
    }),
  ];

  const meta: string[][] = [
    ['Severity', finding.severity],
    ['Status', finding.status],
  ];
  if (finding.cvssScore) {
    meta.push(['CVSS', `${finding.cvssScore} (v${finding.cvssVersion ?? '?'})`]);
    if (finding.cvssVector) meta.push(['CVSS vector', finding.cvssVector]);
  }
  if (finding.cweId) meta.push(['CWE', finding.cweId]);
  if (finding.owner) meta.push(['Remediation owner', finding.owner]);
  if (finding.retestOutcome !== 'NOT_RETESTED') meta.push(['Retest', finding.retestOutcome]);
  const attributes = describeFindingAttributes(finding.type, finding.customFields);
  for (const row of attributes.rows) meta.push([row.label, row.value]);

  out.push(simpleTable(['Field', 'Value'], meta));

  for (const block of attributes.blocks) {
    out.push(
      new Paragraph({
        spacing: { before: 200 },
        children: [new TextRun({ text: block.title, bold: true })],
      }),
      ...markdownParagraphs(block.markdown),
    );
  }

  for (const [label, markdown] of [
    ['Description', finding.description],
    ['Impact', finding.impact],
    ['Remediation', finding.remediation],
    ['Retest notes', finding.retestNotes ?? ''],
  ] as const) {
    if (!markdown.trim()) continue;
    out.push(
      new Paragraph({
        spacing: { before: 200 },
        children: [new TextRun({ text: label, bold: true })],
      }),
      ...markdownParagraphs(markdown),
    );
  }

  if (finding.references.length > 0) {
    out.push(
      new Paragraph({ spacing: { before: 200 }, children: [new TextRun({ text: 'References', bold: true })] }),
      ...finding.references.map(
        (ref) => new Paragraph({ bullet: { level: 0 }, text: `${ref.title} — ${ref.url}` }),
      ),
    );
  }

  if (includeEvidence && entry.evidence.length > 0) {
    out.push(
      new Paragraph({ spacing: { before: 200 }, children: [new TextRun({ text: 'Evidence', bold: true })] }),
    );
    for (const item of entry.evidence) {
      if (!item.mimeType.startsWith('image/')) {
        out.push(
          new Paragraph({ bullet: { level: 0 }, text: `${item.caption ?? item.originalFileName}` }),
        );
        continue;
      }
      try {
        const { buffer } = await readStoredUpload(item.storedPath);
        out.push(
          new Paragraph({
            children: [
              new ImageRun({
                data: buffer,
                // Fixed width keeps screenshots inside the A4 text column; Word does
                // not reflow oversized images.
                transformation: { width: 520, height: 300 },
                type: item.mimeType === 'image/png' ? 'png' : 'jpg',
              }),
            ],
          }),
        );
        if (item.caption) {
          out.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [new TextRun({ text: item.caption, italics: true, size: 18 })],
            }),
          );
        }
      } catch {
        out.push(
          new Paragraph({
            children: [
              new TextRun({
                text: `[missing evidence file: ${item.originalFileName}]`,
                italics: true,
                color: 'B91C1C',
              }),
            ],
          }),
        );
      }
    }
  }

  return out;
}

function heading(text: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 300, after: 150 },
    children: [new TextRun({ text, bold: true })],
  });
}

/** Preserves blank-line paragraph breaks, bullets and fenced code blocks. */
function markdownParagraphs(markdown: string): Paragraph[] {
  const out: Paragraph[] = [];
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  let inFence = false;
  let fenceBuffer: string[] = [];

  const flushFence = () => {
    if (fenceBuffer.length === 0) return;
    for (const line of fenceBuffer) {
      out.push(
        new Paragraph({
          shading: { type: ShadingType.CLEAR, fill: 'F3F4F6' },
          children: [new TextRun({ text: line || ' ', font: 'Courier New', size: 18 })],
        }),
      );
    }
    fenceBuffer = [];
  };

  for (const line of lines) {
    if (line.trimStart().startsWith('```')) {
      if (inFence) flushFence();
      inFence = !inFence;
      continue;
    }
    if (inFence) {
      fenceBuffer.push(line);
      continue;
    }
    const trimmed = line.trim();
    if (!trimmed) continue;

    const bullet = /^[-*+]\s+(.*)$/.exec(trimmed);
    if (bullet) {
      out.push(new Paragraph({ bullet: { level: 0 }, text: markdownToPlainText(bullet[1] ?? '') }));
      continue;
    }
    const ordered = /^\d+[.)]\s+(.*)$/.exec(trimmed);
    if (ordered) {
      out.push(
        new Paragraph({ numbering: { reference: 'ordered', level: 0 }, text: markdownToPlainText(ordered[1] ?? '') }),
      );
      continue;
    }
    out.push(new Paragraph({ text: markdownToPlainText(trimmed) }));
  }
  flushFence();

  return out.length > 0 ? out : [new Paragraph({ text: '' })];
}

function simpleTable(headers: string[], rows: string[][]): Table {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        tableHeader: true,
        children: headers.map(
          (text) =>
            new TableCell({
              shading: { type: ShadingType.CLEAR, fill: 'E5E7EB' },
              children: [new Paragraph({ children: [new TextRun({ text, bold: true, size: 18 })] })],
            }),
        ),
      }),
      ...rows.map(
        (cells) =>
          new TableRow({
            children: cells.map(
              (text) =>
                new TableCell({
                  children: [new Paragraph({ children: [new TextRun({ text, size: 18 })] })],
                }),
            ),
          }),
      ),
    ],
  });
}
