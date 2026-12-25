import { sql } from 'drizzle-orm';
import sharp from 'sharp';
import { db } from '@/db/client';
import { createAssessment } from '@/lib/services/assessments';
import type { AssessmentType } from '@/db/schema/enums';

/** Empties every table. Called in `beforeEach` so tests never depend on each other. */
export async function truncateAll(): Promise<void> {
  await db.execute(sql`
    truncate table
      audit_log,
      report_findings,
      reports,
      report_templates,
      evidence_attachments,
      finding_assets,
      findings,
      assessment_scope_items,
      assessments,
      vulnerability_templates,
      purge_log,
      branding_assets
    restart identity cascade
  `);
}

export async function makeAssessment(type: AssessmentType = 'PENTEST', prefix = 'PT') {
  return createAssessment({
    title: `${type} fixture`,
    clientOrProjectName: 'Fixture Client',
    type,
    leadAssessor: 'Test Assessor',
    findingRefPrefix: prefix,
  });
}

/** Minimal valid PNG produced without touching the filesystem. */
export async function makePng(width = 8, height = 8): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 3, background: { r: 200, g: 30, b: 30 } },
  })
    .png()
    .toBuffer();
}

/** JPEG carrying EXIF metadata, used to prove the ingest pipeline strips it. */
export async function makeJpegWithExif(): Promise<Buffer> {
  return sharp({
    create: { width: 16, height: 16, channels: 3, background: { r: 10, g: 90, b: 200 } },
  })
    .withExif({
      IFD0: {
        Copyright: 'CONFIDENTIAL client site',
        Artist: 'assessor-laptop',
      },
    })
    .jpeg()
    .toBuffer();
}
