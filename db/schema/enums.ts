import { pgEnum } from 'drizzle-orm/pg-core';

/**
 * Activity types. A project selects one or more of these as its scope
 * (`assessment_activities`); a finding carries exactly one.
 *
 * Testing disciplines are listed individually rather than lumped under one "pentest"
 * value, because they are scoped, staffed and *reported* separately — and because their
 * findings carry different attributes: a network finding needs host/port/service, a
 * phishing finding needs campaign delivery rates, and neither fits a URL/parameter shape.
 * Which attribute set applies is resolved by `shapeForActivity()` in
 * lib/validation/custom-fields.ts, so several disciplines can share one shape.
 *
 * `PENTEST` is retained as the unspecified/general value so existing rows stay valid.
 */
export const ASSESSMENT_TYPES = [
  // Offensive
  'EXTERNAL_WEB_APP',
  'INTERNAL_WEB_APP',
  'API_TEST',
  'EXTERNAL_NETWORK',
  'INTERNAL_NETWORK',
  'MOBILE_APP',
  'WIRELESS',
  'SOCIAL_ENGINEERING',
  'PHYSICAL',
  'RED_TEAM',
  'GRAYBOX_TEST',
  'PENTEST',
  // Advisory
  'THREAT_MODEL',
  'SECURE_CODE_REVIEW',
  'CLOUD_REVIEW',
  // Governance
  'COMPLIANCE',
  'CUSTOM',
] as const;

/**
 * Project lifecycle, in order. It follows the assessor's actual workflow rather than a
 * generic open/closed flag: findings are produced during TESTING, written up during
 * REPORTING, handed over at DELIVERED, and then verified during RETEST once developers
 * report fixes. ARCHIVED is the terminal state (see `assessments.archivedAt`).
 */
export const ASSESSMENT_STATUSES = [
  'DRAFT',
  'IN_PROGRESS',
  'REPORTING',
  'DELIVERED',
  'RETEST',
  'COMPLETED',
  'ARCHIVED',
] as const;

export const SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFORMATIONAL'] as const;

export const FINDING_STATUSES = [
  'DRAFT',
  'CONFIRMED',
  'REMEDIATED',
  'ACCEPTED_RISK',
  'FALSE_POSITIVE',
] as const;

export const RETEST_OUTCOMES = [
  'NOT_RETESTED',
  'FIXED',
  'PARTIALLY_FIXED',
  'NOT_FIXED',
] as const;

export const REPORT_STATUSES = ['DRAFT', 'FINAL'] as const;

export const AUDIT_ACTIONS = ['CREATE', 'UPDATE', 'DELETE', 'RESTORE', 'EXPORT'] as const;

export const assessmentTypeEnum = pgEnum('assessment_type', ASSESSMENT_TYPES);
export const assessmentStatusEnum = pgEnum('assessment_status', ASSESSMENT_STATUSES);
export const severityEnum = pgEnum('severity', SEVERITIES);
export const findingStatusEnum = pgEnum('finding_status', FINDING_STATUSES);
export const retestOutcomeEnum = pgEnum('retest_outcome', RETEST_OUTCOMES);
export const reportStatusEnum = pgEnum('report_status', REPORT_STATUSES);
export const auditActionEnum = pgEnum('audit_action', AUDIT_ACTIONS);

export type AssessmentType = (typeof ASSESSMENT_TYPES)[number];
export type AssessmentStatus = (typeof ASSESSMENT_STATUSES)[number];
export type Severity = (typeof SEVERITIES)[number];
export type FindingStatus = (typeof FINDING_STATUSES)[number];
export type RetestOutcome = (typeof RETEST_OUTCOMES)[number];
export type ReportStatus = (typeof REPORT_STATUSES)[number];
export type AuditAction = (typeof AUDIT_ACTIONS)[number];
