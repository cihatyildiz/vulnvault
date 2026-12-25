import { z } from 'zod';
import type { AssessmentType } from '@/db/schema/enums';
import { markdownText } from './common';

/* -------------------------------------------------------------------------- */
/*  Shared vocabularies                                                       */
/* -------------------------------------------------------------------------- */

export const STRIDE_CATEGORIES = [
  'SPOOFING',
  'TAMPERING',
  'REPUDIATION',
  'INFORMATION_DISCLOSURE',
  'DENIAL_OF_SERVICE',
  'ELEVATION_OF_PRIVILEGE',
] as const;

export const LIKELIHOODS = ['RARE', 'UNLIKELY', 'POSSIBLE', 'LIKELY', 'ALMOST_CERTAIN'] as const;

export const IMPACT_RATINGS = ['NEGLIGIBLE', 'MINOR', 'MODERATE', 'MAJOR', 'SEVERE'] as const;

export const COMPLIANCE_FRAMEWORKS = [
  'SOC2',
  'ISO_27001',
  'PCI_DSS',
  'NIST_800_53',
  'CIS',
  'OTHER',
] as const;

export const GRAYBOX_ACCESS_LEVELS = [
  'ANONYMOUS',
  'STANDARD_USER',
  'PRIVILEGED_USER',
  'ADMIN',
] as const;

export const GRAYBOX_ARTIFACTS = [
  'CREDENTIALS',
  'ARCHITECTURE_DIAGRAM',
  'API_SPECIFICATION',
  'SOURCE_EXCERPTS',
  'TEST_DATA',
  'INFRASTRUCTURE_ACCESS',
] as const;

export const EXPLOITABILITY = ['THEORETICAL', 'PROVEN'] as const;

export const SOCIAL_CHANNELS = ['EMAIL', 'SMS', 'VOICE', 'IN_PERSON', 'CHAT'] as const;

export const MOBILE_PLATFORMS = ['IOS', 'ANDROID'] as const;

export const WIRELESS_ENCRYPTION = [
  'OPEN',
  'WEP',
  'WPA',
  'WPA2_PSK',
  'WPA2_ENTERPRISE',
  'WPA3',
] as const;

export const CLOUD_PROVIDERS = ['AWS', 'AZURE', 'GCP', 'OTHER'] as const;

/* -------------------------------------------------------------------------- */
/*  Attribute shapes                                                          */
/* -------------------------------------------------------------------------- */

/**
 * `kind` is the *shape* of the attribute set, not the activity. Several disciplines
 * share a shape — external and internal network testing produce the same kind of
 * finding — so these literals stay stable and independent of the activity taxonomy,
 * and existing rows keep validating when a new discipline is added.
 */

/** Web, API and general application testing. */
const webFields = z.object({
  kind: z.literal('PENTEST'),
  targets: z.array(z.string().trim().min(1).max(500)).max(200).default([]),
  parameter: z.string().trim().max(200).optional(),
  attackVector: z.string().trim().max(500).optional(),
  stepsToReproduce: markdownText.optional(),
  exploitability: z.enum(EXPLOITABILITY).default('PROVEN'),
});

/**
 * Graybox testing is application-shaped, but the report must state what the tester was
 * given — the same finding carries different weight found blind.
 */
const grayboxFields = z.object({
  kind: z.literal('GRAYBOX_TEST'),
  targets: z.array(z.string().trim().min(1).max(500)).max(200).default([]),
  accessLevel: z.enum(GRAYBOX_ACCESS_LEVELS).default('STANDARD_USER'),
  providedArtifacts: z.array(z.enum(GRAYBOX_ARTIFACTS)).max(10).default([]),
  attackVector: z.string().trim().max(500).optional(),
  stepsToReproduce: markdownText.optional(),
  exploitability: z.enum(EXPLOITABILITY).default('PROVEN'),
});

/**
 * Infrastructure testing. A network finding is identified by host/port/service rather
 * than a URL and parameter, and is usually tied to a CVE rather than a CWE.
 */
const networkFields = z.object({
  kind: z.literal('NETWORK'),
  hosts: z.array(z.string().trim().min(1).max(200)).max(500).default([]),
  port: z.number().int().min(0).max(65535).optional(),
  protocol: z.enum(['TCP', 'UDP', 'ICMP', 'OTHER']).default('TCP'),
  service: z.string().trim().max(120).optional(),
  serviceVersion: z.string().trim().max(200).optional(),
  cveIds: z
    .array(z.string().trim().toUpperCase().regex(/^CVE-\d{4}-\d{4,}$/, 'Expected CVE-2024-1234'))
    .max(50)
    .default([]),
  /** The command that demonstrates it — exported inside a fenced block. */
  proofCommand: z.string().max(4000).optional(),
  exploitability: z.enum(EXPLOITABILITY).default('PROVEN'),
});

/**
 * Social engineering. The finding is a campaign result, so the attributes are delivery
 * and response counts — there is no host or parameter to record.
 */
const socialFields = z
  .object({
    kind: z.literal('SOCIAL'),
    campaign: z.string().trim().max(200).optional(),
    channel: z.enum(SOCIAL_CHANNELS).default('EMAIL'),
    pretext: z.string().trim().max(500).optional(),
    targeted: z.number().int().min(0).max(1_000_000).default(0),
    delivered: z.number().int().min(0).max(1_000_000).default(0),
    opened: z.number().int().min(0).max(1_000_000).default(0),
    clicked: z.number().int().min(0).max(1_000_000).default(0),
    submittedCredentials: z.number().int().min(0).max(1_000_000).default(0),
    reportedToSecurity: z.number().int().min(0).max(1_000_000).default(0),
    /** What the campaign actually obtained, in words. */
    outcome: markdownText.optional(),
  })
  .refine((v) => v.targeted === 0 || v.delivered <= v.targeted, {
    message: 'delivered cannot exceed targeted',
    path: ['delivered'],
  })
  .refine((v) => v.clicked === 0 || v.submittedCredentials <= v.clicked, {
    message: 'submittedCredentials cannot exceed clicked',
    path: ['submittedCredentials'],
  });

const mobileFields = z.object({
  kind: z.literal('MOBILE'),
  platform: z.enum(MOBILE_PLATFORMS).default('ANDROID'),
  packageName: z.string().trim().max(300).optional(),
  appVersion: z.string().trim().max(60).optional(),
  component: z.string().trim().max(300).optional(),
  /** Where the weakness lives: on-device storage, transport, or the binary itself. */
  surface: z
    .enum(['LOCAL_STORAGE', 'TRANSPORT', 'BINARY', 'IPC', 'BACKEND_API', 'OTHER'])
    .default('OTHER'),
  stepsToReproduce: markdownText.optional(),
  exploitability: z.enum(EXPLOITABILITY).default('PROVEN'),
});

const wirelessFields = z.object({
  kind: z.literal('WIRELESS'),
  ssid: z.string().trim().max(120).optional(),
  bssid: z.string().trim().max(64).optional(),
  encryption: z.enum(WIRELESS_ENCRYPTION).default('WPA2_PSK'),
  channel: z.number().int().min(1).max(200).optional(),
  attack: z.string().trim().max(300).optional(),
  location: z.string().trim().max(300).optional(),
  exploitability: z.enum(EXPLOITABILITY).default('PROVEN'),
});

const physicalFields = z.object({
  kind: z.literal('PHYSICAL'),
  site: z.string().trim().max(300).optional(),
  controlBypassed: z.string().trim().max(300).optional(),
  method: z.string().trim().max(500).optional(),
  accessObtained: z.string().trim().max(500).optional(),
  witnessed: z.boolean().default(false),
  stepsToReproduce: markdownText.optional(),
});

const cloudFields = z.object({
  kind: z.literal('CLOUD'),
  provider: z.enum(CLOUD_PROVIDERS).default('AWS'),
  accountOrSubscription: z.string().trim().max(200).optional(),
  region: z.string().trim().max(60).optional(),
  service: z.string().trim().max(120).optional(),
  resourceId: z.string().trim().max(500).optional(),
  /** Benchmark reference, e.g. a CIS control number. */
  benchmarkControl: z.string().trim().max(120).optional(),
  currentSetting: z.string().trim().max(500).optional(),
  expectedSetting: z.string().trim().max(500).optional(),
});

const threatModelFields = z.object({
  kind: z.literal('THREAT_MODEL'),
  stride: z.array(z.enum(STRIDE_CATEGORIES)).min(1).max(6),
  threatActor: z.string().trim().max(300).optional(),
  trustBoundary: z.string().trim().max(300).optional(),
  dfdReference: z.string().trim().max(300).optional(),
  likelihood: z.enum(LIKELIHOODS),
  impactRating: z.enum(IMPACT_RATINGS),
  mitigationStatus: z.enum(['UNMITIGATED', 'PLANNED', 'PARTIAL', 'MITIGATED', 'ACCEPTED']),
});

const secureCodeReviewFields = z
  .object({
    kind: z.literal('SECURE_CODE_REVIEW'),
    repoUrl: z.string().trim().max(1000).optional(),
    /** Branch name or commit SHA. */
    ref: z.string().trim().max(200).optional(),
    filePath: z.string().trim().max(1000).optional(),
    lineStart: z.number().int().positive().max(10_000_000).optional(),
    lineEnd: z.number().int().positive().max(10_000_000).optional(),
    language: z.string().trim().max(50).optional(),
    codeSnippet: z.string().max(50_000).optional(),
    source: z.string().trim().max(500).optional(),
    sink: z.string().trim().max(500).optional(),
    dataFlowNotes: markdownText.optional(),
  })
  .refine((v) => v.lineStart === undefined || v.lineEnd === undefined || v.lineEnd >= v.lineStart, {
    message: 'lineEnd must be greater than or equal to lineStart',
    path: ['lineEnd'],
  });

const complianceFields = z
  .object({
    kind: z.literal('COMPLIANCE'),
    framework: z.enum(COMPLIANCE_FRAMEWORKS),
    frameworkOther: z.string().trim().max(200).optional(),
    controlId: z.string().trim().min(1).max(100),
    controlTitle: z.string().trim().max(500).optional(),
    auditStatus: z.enum([
      'COMPLIANT',
      'NON_COMPLIANT',
      'COMPENSATING_CONTROL',
      'NOT_APPLICABLE',
    ]),
    gapDescription: markdownText.optional(),
    evidenceRequested: z.string().trim().max(2000).optional(),
  })
  .refine((v) => v.framework !== 'OTHER' || Boolean(v.frameworkOther?.trim()), {
    message: 'Name the framework when choosing OTHER',
    path: ['frameworkOther'],
  });

const customFields = z.object({
  kind: z.literal('CUSTOM'),
  fields: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(200),
        value: z.string().max(10_000),
        type: z.enum(['TEXT', 'LONG_TEXT', 'URL', 'NUMBER', 'DATE']).default('TEXT'),
      }),
    )
    .max(100)
    .default([]),
});

export const findingCustomFieldsSchema = z.discriminatedUnion('kind', [
  webFields,
  grayboxFields,
  networkFields,
  socialFields,
  mobileFields,
  wirelessFields,
  physicalFields,
  cloudFields,
  threatModelFields,
  secureCodeReviewFields,
  complianceFields,
  customFields,
]);

export type FindingCustomFields = z.infer<typeof findingCustomFieldsSchema>;
export type FindingShape = FindingCustomFields['kind'];

export type WebFields = z.infer<typeof webFields>;
export type GrayboxFields = z.infer<typeof grayboxFields>;
export type NetworkFields = z.infer<typeof networkFields>;
export type SocialFields = z.infer<typeof socialFields>;
export type MobileFields = z.infer<typeof mobileFields>;
export type WirelessFields = z.infer<typeof wirelessFields>;
export type PhysicalFields = z.infer<typeof physicalFields>;
export type CloudFields = z.infer<typeof cloudFields>;
export type ThreatModelFields = z.infer<typeof threatModelFields>;
export type SecureCodeReviewFields = z.infer<typeof secureCodeReviewFields>;
export type ComplianceFields = z.infer<typeof complianceFields>;
export type CustomKvFields = z.infer<typeof customFields>;

/* -------------------------------------------------------------------------- */
/*  Activity to shape mapping                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Which attribute set each discipline uses. Adding an activity is a compile error here
 * until it is mapped, and mapping it onto an existing shape costs nothing — that is the
 * point of keeping the taxonomy separate from the shapes.
 */
const SHAPE_BY_ACTIVITY = {
  EXTERNAL_WEB_APP: 'PENTEST',
  INTERNAL_WEB_APP: 'PENTEST',
  API_TEST: 'PENTEST',
  RED_TEAM: 'PENTEST',
  PENTEST: 'PENTEST',
  GRAYBOX_TEST: 'GRAYBOX_TEST',
  EXTERNAL_NETWORK: 'NETWORK',
  INTERNAL_NETWORK: 'NETWORK',
  MOBILE_APP: 'MOBILE',
  WIRELESS: 'WIRELESS',
  SOCIAL_ENGINEERING: 'SOCIAL',
  PHYSICAL: 'PHYSICAL',
  CLOUD_REVIEW: 'CLOUD',
  THREAT_MODEL: 'THREAT_MODEL',
  SECURE_CODE_REVIEW: 'SECURE_CODE_REVIEW',
  COMPLIANCE: 'COMPLIANCE',
  CUSTOM: 'CUSTOM',
} as const satisfies Record<AssessmentType, FindingShape>;

export function shapeForActivity(type: AssessmentType): FindingShape {
  return SHAPE_BY_ACTIVITY[type];
}

const SCHEMA_BY_SHAPE = {
  PENTEST: webFields,
  GRAYBOX_TEST: grayboxFields,
  NETWORK: networkFields,
  SOCIAL: socialFields,
  MOBILE: mobileFields,
  WIRELESS: wirelessFields,
  PHYSICAL: physicalFields,
  CLOUD: cloudFields,
  THREAT_MODEL: threatModelFields,
  SECURE_CODE_REVIEW: secureCodeReviewFields,
  COMPLIANCE: complianceFields,
  CUSTOM: customFields,
} as const satisfies Record<FindingShape, z.ZodType>;

/** Schema for the attribute set a given activity produces. */
export function customFieldsSchemaFor(type: AssessmentType) {
  return SCHEMA_BY_SHAPE[shapeForActivity(type)];
}

/** Zero value for a newly created finding of the given activity. */
export function emptyCustomFields(type: AssessmentType): FindingCustomFields {
  switch (shapeForActivity(type)) {
    case 'PENTEST':
      return { kind: 'PENTEST', targets: [], exploitability: 'PROVEN' };
    case 'GRAYBOX_TEST':
      return {
        kind: 'GRAYBOX_TEST',
        targets: [],
        accessLevel: 'STANDARD_USER',
        providedArtifacts: [],
        exploitability: 'PROVEN',
      };
    case 'NETWORK':
      return { kind: 'NETWORK', hosts: [], protocol: 'TCP', cveIds: [], exploitability: 'PROVEN' };
    case 'SOCIAL':
      return {
        kind: 'SOCIAL',
        channel: 'EMAIL',
        targeted: 0,
        delivered: 0,
        opened: 0,
        clicked: 0,
        submittedCredentials: 0,
        reportedToSecurity: 0,
      };
    case 'MOBILE':
      return { kind: 'MOBILE', platform: 'ANDROID', surface: 'OTHER', exploitability: 'PROVEN' };
    case 'WIRELESS':
      return { kind: 'WIRELESS', encryption: 'WPA2_PSK', exploitability: 'PROVEN' };
    case 'PHYSICAL':
      return { kind: 'PHYSICAL', witnessed: false };
    case 'CLOUD':
      return { kind: 'CLOUD', provider: 'AWS' };
    case 'THREAT_MODEL':
      return {
        kind: 'THREAT_MODEL',
        stride: ['TAMPERING'],
        likelihood: 'POSSIBLE',
        impactRating: 'MODERATE',
        mitigationStatus: 'UNMITIGATED',
      };
    case 'SECURE_CODE_REVIEW':
      return { kind: 'SECURE_CODE_REVIEW' };
    case 'COMPLIANCE':
      return {
        kind: 'COMPLIANCE',
        framework: 'SOC2',
        controlId: 'TBD',
        auditStatus: 'NON_COMPLIANT',
      };
    case 'CUSTOM':
      return { kind: 'CUSTOM', fields: [] };
  }
}

/**
 * Read path: legacy or hand-edited rows must not crash a page render. Falls back to the
 * activity's zero value and reports whether the stored payload was usable.
 */
export function parseCustomFieldsSafe(
  type: AssessmentType,
  value: unknown,
): { ok: boolean; data: FindingCustomFields } {
  const result = findingCustomFieldsSchema.safeParse(value);
  if (result.success && result.data.kind === shapeForActivity(type)) {
    return { ok: true, data: result.data };
  }
  return { ok: false, data: emptyCustomFields(type) };
}

/* -------------------------------------------------------------------------- */
/*  Presentation metadata                                                     */
/* -------------------------------------------------------------------------- */

export const ASSESSMENT_TYPE_LABELS: Record<AssessmentType, string> = {
  EXTERNAL_WEB_APP: 'External Web Application',
  INTERNAL_WEB_APP: 'Internal Web Application',
  API_TEST: 'API Testing',
  EXTERNAL_NETWORK: 'External Network',
  INTERNAL_NETWORK: 'Internal Network',
  MOBILE_APP: 'Mobile Application',
  WIRELESS: 'Wireless',
  SOCIAL_ENGINEERING: 'Social Engineering',
  PHYSICAL: 'Physical Security',
  RED_TEAM: 'Red Team',
  GRAYBOX_TEST: 'Graybox Testing',
  PENTEST: 'Penetration Test (general)',
  THREAT_MODEL: 'Threat Model',
  SECURE_CODE_REVIEW: 'Secure Code Review',
  CLOUD_REVIEW: 'Cloud Configuration Review',
  COMPLIANCE: 'Compliance / Audit',
  CUSTOM: 'Custom',
};

export const ACTIVITY_CATEGORIES = ['OFFENSIVE', 'ADVISORY', 'GOVERNANCE'] as const;
export type ActivityCategory = (typeof ACTIVITY_CATEGORIES)[number];

export const ACTIVITY_CATEGORY_LABELS: Record<ActivityCategory, string> = {
  OFFENSIVE: 'Offensive testing',
  ADVISORY: 'Advisory review',
  GOVERNANCE: 'Governance',
};

/** Groups the scope picker so a 17-item list stays readable. */
export const CATEGORY_BY_ACTIVITY = {
  EXTERNAL_WEB_APP: 'OFFENSIVE',
  INTERNAL_WEB_APP: 'OFFENSIVE',
  API_TEST: 'OFFENSIVE',
  EXTERNAL_NETWORK: 'OFFENSIVE',
  INTERNAL_NETWORK: 'OFFENSIVE',
  MOBILE_APP: 'OFFENSIVE',
  WIRELESS: 'OFFENSIVE',
  SOCIAL_ENGINEERING: 'OFFENSIVE',
  PHYSICAL: 'OFFENSIVE',
  RED_TEAM: 'OFFENSIVE',
  GRAYBOX_TEST: 'OFFENSIVE',
  PENTEST: 'OFFENSIVE',
  THREAT_MODEL: 'ADVISORY',
  SECURE_CODE_REVIEW: 'ADVISORY',
  CLOUD_REVIEW: 'ADVISORY',
  COMPLIANCE: 'GOVERNANCE',
  CUSTOM: 'GOVERNANCE',
} as const satisfies Record<AssessmentType, ActivityCategory>;

/** Suggested finding-reference prefix per discipline. */
export const REF_PREFIX_BY_ACTIVITY: Record<AssessmentType, string> = {
  EXTERNAL_WEB_APP: 'EWA',
  INTERNAL_WEB_APP: 'IWA',
  API_TEST: 'API',
  EXTERNAL_NETWORK: 'ENT',
  INTERNAL_NETWORK: 'INT',
  MOBILE_APP: 'MOB',
  WIRELESS: 'WIFI',
  SOCIAL_ENGINEERING: 'SE',
  PHYSICAL: 'PHY',
  RED_TEAM: 'RT',
  GRAYBOX_TEST: 'GB',
  PENTEST: 'PT',
  THREAT_MODEL: 'TM',
  SECURE_CODE_REVIEW: 'SCR',
  CLOUD_REVIEW: 'CLD',
  COMPLIANCE: 'AUD',
  CUSTOM: 'F',
};
