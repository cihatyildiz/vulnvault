import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/db/client';
import { evidenceAttachments } from '@/db/schema';
import { GET as healthGet } from '@/app/api/health/route';
import { POST as uploadPost } from '@/app/api/uploads/route';
import { GET as serveUpload } from '@/app/api/uploads/[...path]/route';
import { GET as exportMd } from '@/app/api/reports/[id]/export-md/route';
import { GET as exportDocx } from '@/app/api/reports/[id]/export-docx/route';
import { createFinding } from '@/lib/services/findings';
import { attachEvidence } from '@/lib/services/evidence';
import { createReport } from '@/lib/services/reports';
import { makeAssessment, makePng, truncateAll } from '../helpers/db';

beforeEach(truncateAll);

/** Route handlers are exercised directly, so no dev server is needed. */
const params = <T,>(value: T) => ({ params: Promise.resolve(value) });

describe('GET /api/health', () => {
  it('reports the database as reachable', async () => {
    const response = await healthGet();
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true, database: 'up' });
  });
});

describe('POST /api/uploads', () => {
  async function postFile(
    file: File,
    fields: Record<string, string> = {},
  ): Promise<Response> {
    const form = new FormData();
    form.set('file', file);
    for (const [key, value] of Object.entries(fields)) form.set(key, value);
    return uploadPost(new Request('http://127.0.0.1:3000/api/uploads', { method: 'POST', body: form }));
  }

  it('stores a PNG and returns the evidence row', async () => {
    const assessment = await makeAssessment('PENTEST');
    const finding = await createFinding({ assessmentId: assessment.id, title: 'x' });
    const png = await makePng();

    const response = await postFile(new File([new Uint8Array(png)], 'poc.png', { type: 'image/png' }), {
      findingId: finding.id,
      caption: 'Injected response',
    });

    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.ok).toBe(true);
    expect(body.data.mimeType).toBe('image/png');
    expect(body.data.caption).toBe('Injected response');
  });

  it('rejects an SVG regardless of the declared content type', async () => {
    const assessment = await makeAssessment('PENTEST');
    const finding = await createFinding({ assessmentId: assessment.id, title: 'x' });

    const response = await postFile(
      // Client claims PNG; the bytes are SVG. The declared type is ignored.
      new File(['<svg onload="alert(1)"/>'], 'diagram.png', { type: 'image/png' }),
      { findingId: finding.id },
    );

    expect(response.status).toBe(415);
  });

  it('rejects an upload with no owner', async () => {
    const response = await postFile(new File([new Uint8Array(await makePng())], 'poc.png'));
    expect(response.status).toBe(400);
  });

  it('404s for an unknown finding', async () => {
    const response = await postFile(new File([new Uint8Array(await makePng())], 'poc.png'), {
      findingId: '00000000-0000-0000-0000-000000000000',
    });
    expect(response.status).toBe(404);
  });

  it('400s when the body is not multipart', async () => {
    const response = await uploadPost(
      new Request('http://127.0.0.1:3000/api/uploads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{"file":"x"}',
      }),
    );
    expect(response.status).toBe(400);
  });
});

describe('GET /api/uploads/[...path]', () => {
  async function storedEvidence() {
    const assessment = await makeAssessment('PENTEST');
    const finding = await createFinding({ assessmentId: assessment.id, title: 'x' });
    return attachEvidence(
      { findingId: finding.id, caption: 'PoC' },
      { bytes: await makePng(), fileName: 'poc.png' },
    );
  }

  it('serves a stored image inline with hardening headers', async () => {
    const evidence = await storedEvidence();
    const response = await serveUpload(
      new Request('http://127.0.0.1:3000/api/uploads'),
      params({ path: evidence.storedPath.split('/') }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('image/png');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(response.headers.get('Content-Security-Policy')).toContain('sandbox');
    expect(response.headers.get('Content-Disposition')).toContain('inline');
    expect(response.headers.get('Content-Disposition')).toContain('poc.png');
  });

  it('forces a download for non-image types', async () => {
    const assessment = await makeAssessment('PENTEST');
    const finding = await createFinding({ assessmentId: assessment.id, title: 'x' });
    const evidence = await attachEvidence(
      { findingId: finding.id },
      { bytes: Buffer.from('GET /x HTTP/1.1\nHost: a.example\n'), fileName: 'request.txt' },
    );

    const response = await serveUpload(
      new Request('http://127.0.0.1:3000/api/uploads'),
      params({ path: evidence.storedPath.split('/') }),
    );

    expect(response.headers.get('Content-Type')).toBe('text/plain');
    expect(response.headers.get('Content-Disposition')).toContain('attachment');
  });

  it.each([
    ['../../../../etc/passwd', [' ..', '..', '..', '..', 'etc', 'passwd']],
    ['traversal', ['..', '..', '..', '..', 'etc', 'passwd']],
    ['absolute', ['', 'etc', 'passwd']],
    ['encoded (already decoded by the router)', ['..%2f..%2fetc', 'passwd']],
  ])('refuses to read outside the uploads root: %s', async (_label, segments) => {
    const response = await serveUpload(
      new Request('http://127.0.0.1:3000/api/uploads'),
      params({ path: segments }),
    );

    // Either the containment check (400) or the database lookup (404) refuses it, and
    // in no case is file content returned.
    expect([400, 404]).toContain(response.status);
    const body = await response.json();
    expect(body.ok).toBe(false);
  });

  it('404s for a path that exists on disk but is not a known evidence row', async () => {
    // Defence in depth: only files this app deliberately recorded are servable.
    const evidence = await storedEvidence();
    await db.delete(evidenceAttachments).where(eq(evidenceAttachments.id, evidence.id));

    const response = await serveUpload(
      new Request('http://127.0.0.1:3000/api/uploads'),
      params({ path: evidence.storedPath.split('/') }),
    );
    expect(response.status).toBe(404);
  });
});

describe('GET /api/reports/[id]/export-md', () => {
  async function reportWithFinding() {
    const assessment = await makeAssessment('PENTEST', 'PT');
    await createFinding({
      assessmentId: assessment.id,
      title: 'SQL injection',
      severity: 'CRITICAL',
      cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H',
      description: 'Concatenated SQL.',
    });
    return createReport({ assessmentId: assessment.id, title: 'Report', version: '1.0' });
  }

  it('returns markdown as a download, never as html', async () => {
    const report = await reportWithFinding();
    const response = await exportMd(
      new Request('http://127.0.0.1:3000'),
      params({ id: report.id }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('text/markdown; charset=utf-8');
    expect(response.headers.get('Content-Type')).not.toContain('html');
    expect(response.headers.get('Content-Disposition')).toContain('attachment');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');

    const body = await response.text();
    expect(body).toContain('PT-001 — SQL injection');
    expect(body).toContain('| CRITICAL | 1 |');
  });

  it('404s for an unknown report', async () => {
    const response = await exportMd(
      new Request('http://127.0.0.1:3000'),
      params({ id: '00000000-0000-0000-0000-000000000000' }),
    );
    expect(response.status).toBe(404);
  });
});

describe('GET /api/reports/[id]/export-docx', () => {
  it('returns an OOXML document', async () => {
    const assessment = await makeAssessment('PENTEST', 'PT');
    await createFinding({ assessmentId: assessment.id, title: 'Finding' });
    const report = await createReport({ assessmentId: assessment.id, title: 'Report' });

    const response = await exportDocx(
      new Request('http://127.0.0.1:3000'),
      params({ id: report.id }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toContain('wordprocessingml');
    const bytes = Buffer.from(await response.arrayBuffer());
    expect(bytes.subarray(0, 2).toString('latin1')).toBe('PK');
  });
});
