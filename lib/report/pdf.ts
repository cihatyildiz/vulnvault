import { PDFDocument } from 'pdf-lib';
import puppeteer, { type Browser, type PDFOptions } from 'puppeteer';
import { getEnv } from '@/lib/env';
import type { HeaderFooterConfig } from '@/lib/validation/report-config';

/** Hosts the export is allowed to fetch from. Everything else is aborted. */
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

export interface PdfRenderResult {
  bytes: Uint8Array;
  /** URLs the interceptor refused, surfaced so the caller can log/report them. */
  blockedRequests: string[];
  pageCount: number;
}

const MARGIN = { top: '22mm', bottom: '20mm', left: '18mm', right: '18mm' } as const;

/**
 * Renders the print preview to PDF.
 *
 * Two security properties matter here and are both enforced, not assumed:
 *
 * 1. **No egress.** Finding bodies contain attacker-supplied URLs copied out of a
 *    target application. Without interception, every export would fetch them from the
 *    assessor's machine — an outbound beacon that confirms the report was opened, and an
 *    SSRF from whatever network position this host holds. Any non-loopback request is
 *    aborted and recorded.
 * 2. **No script execution.** The preview is fully server-rendered (charts are inline
 *    SVG), so JavaScript is disabled outright for the render.
 *
 * The Chromium sandbox is deliberately left enabled — no `--no-sandbox`.
 */
export async function renderReportPdf(
  reportId: string,
  headerFooter: HeaderFooterConfig,
  documentTitle: string,
): Promise<PdfRenderResult> {
  const blockedRequests: string[] = [];
  let browser: Browser | null = null;

  try {
    browser = await puppeteer.launch({ headless: true });
    const page = await browser.newPage();

    await page.setJavaScriptEnabled(false);
    await page.setRequestInterception(true);
    page.on('request', (request) => {
      const url = request.url();
      if (url.startsWith('data:') || url.startsWith('about:') || url.startsWith('blob:')) {
        void request.continue();
        return;
      }
      let hostname: string;
      try {
        hostname = new URL(url).hostname;
      } catch {
        blockedRequests.push(url);
        void request.abort('blockedbyclient');
        return;
      }
      if (LOOPBACK_HOSTS.has(hostname)) {
        void request.continue();
        return;
      }
      blockedRequests.push(url);
      void request.abort('blockedbyclient');
    });

    const target = new URL(`/reports/${reportId}/preview`, getEnv().APP_BASE_URL).toString();
    const response = await page.goto(target, {
      waitUntil: 'networkidle0',
      timeout: 60_000,
    });
    if (!response || !response.ok()) {
      throw new PdfRenderError(
        `Preview returned ${response?.status() ?? 'no response'} for ${target}`,
      );
    }
    await page.emulateMediaType('print');

    const base: PDFOptions = {
      format: 'A4',
      printBackground: true,
      preferCSSPageSize: false,
      margin: MARGIN,
    };

    /**
     * Page numbering comes from Chromium's header/footer templates. CSS `@page`
     * counters are not evaluated by print-to-PDF, so `content: counter(page)` silently
     * renders nothing — this is the only mechanism that works.
     *
     * The cover is rendered separately with no footer and then prepended, which yields
     * the usual convention: the cover is unnumbered and "Page 1" is the first content
     * page.
     */
    const cover = await page.pdf({ ...base, pageRanges: '1', displayHeaderFooter: false });

    let body: Uint8Array | null = null;
    try {
      body = await page.pdf({
        ...base,
        pageRanges: '2-',
        displayHeaderFooter: headerFooter.showPageNumbers,
        headerTemplate: headerTemplate(headerFooter, documentTitle),
        footerTemplate: footerTemplate(headerFooter),
      });
    } catch {
      // Single-page report: '2-' is out of range, so the cover render is the document.
      body = null;
    }

    const merged = await mergePdfs(cover, body);
    return { ...merged, blockedRequests };
  } finally {
    await browser?.close().catch(() => undefined);
  }
}

async function mergePdfs(
  cover: Uint8Array,
  body: Uint8Array | null,
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  if (!body) {
    const doc = await PDFDocument.load(cover);
    return { bytes: cover, pageCount: doc.getPageCount() };
  }
  const out = await PDFDocument.create();
  for (const source of [cover, body]) {
    const doc = await PDFDocument.load(source);
    const pages = await out.copyPages(doc, doc.getPageIndices());
    for (const page of pages) out.addPage(page);
  }
  return { bytes: await out.save(), pageCount: out.getPageCount() };
}

/** Chromium renders these templates in an isolated context; keep styles inline. */
function headerTemplate(config: HeaderFooterConfig, documentTitle: string): string {
  const left = escapeHtml(config.headerText ?? documentTitle);
  const right = escapeHtml(config.confidentialityLabel);
  return `<div style="width:100%;font-family:-apple-system,Helvetica,Arial,sans-serif;font-size:8pt;color:#666;padding:0 18mm;display:flex;justify-content:space-between;">
    <span>${left}</span><span>${right}</span>
  </div>`;
}

function footerTemplate(config: HeaderFooterConfig): string {
  const left = escapeHtml(config.footerText ?? '');
  return `<div style="width:100%;font-family:-apple-system,Helvetica,Arial,sans-serif;font-size:8pt;color:#666;padding:0 18mm;display:flex;justify-content:space-between;">
    <span>${left}</span>
    <span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span>
  </div>`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class PdfRenderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PdfRenderError';
  }
}
