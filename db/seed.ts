import { sql } from 'drizzle-orm';
import { closePool, db } from './client';
import { SEED_TEMPLATES } from './seed-data/knowledge-base';
import { addScopeItem, archiveAssessment, createAssessment } from '@/lib/services/assessments';
import { createFinding } from '@/lib/services/findings';
import { createTemplateFromFinding, upsertTemplate } from '@/lib/services/knowledge-base';
import { upsertVariable } from '@/lib/services/project-config';
import { extractPlaceholders } from '@/lib/validation/knowledge-base';
import { createReport, upsertReportTemplate } from '@/lib/services/reports';
import { updateReport } from '@/lib/services/reports';
import {
  DEFAULT_HEADER_FOOTER,
  DEFAULT_SECTIONS,
} from '@/lib/validation/report-config';

/**
 * Development seed. Truncates first so it is repeatable — this is a local single-user
 * tool and the seed is explicitly destructive rather than merging.
 */
async function reset() {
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
      assessment_activities,
      assessment_variables,
      assessments,
      vulnerability_templates
    restart identity cascade
  `);
}

async function seedKnowledgeBase() {
  for (const template of SEED_TEMPLATES) {
    /**
     * Templates that do not declare their variables get them inferred from the
     * `{{token}}`s in their bodies. Both paths are supported at runtime; seeding a mix
     * exercises each.
     */
    const declared =
      template.variables ??
      extractPlaceholders(
        template.title,
        template.descriptionTemplate,
        template.impactTemplate,
        template.remediationTemplate,
      ).map((name) => ({ name, label: name, type: 'TEXT' as const, required: false }));

    await upsertTemplate({ ...template, variables: declared });
  }
  return SEED_TEMPLATES.length;
}

async function seedPentest() {
  const assessment = await createAssessment({
    title: 'Q3 External Web Application Assessment',
    clientOrProjectName: 'Northwind Retail',
    type: 'EXTERNAL_WEB_APP',
    // A single security review covering several disciplines — the common real shape.
    activityTypes: ['EXTERNAL_WEB_APP', 'EXTERNAL_NETWORK', 'GRAYBOX_TEST', 'THREAT_MODEL'],
    status: 'IN_PROGRESS',
    leadAssessor: 'Alex Morgan',
    startDate: '2026-08-10',
    endDate: '2026-08-21',
    findingRefPrefix: 'PT',
    clientContacts: [
      {
        name: 'Dana Whitfield',
        role: 'PRIMARY',
        jobTitle: 'Head of Information Security',
        email: 'd.whitfield@northwind.example',
        phone: '+44 20 7946 0102',
      },
      {
        name: 'Marcus Adeyemi',
        role: 'TECHNICAL',
        jobTitle: 'Platform Engineering Lead',
        email: 'm.adeyemi@northwind.example',
      },
    ],
    scopeSummary:
      'Black-box then authenticated testing of the customer-facing storefront and its supporting APIs. Denial-of-service testing and social engineering were excluded by agreement.',
    methodologySummary: `Testing followed the OWASP Web Security Testing Guide, covering:

- Reconnaissance and attack-surface mapping
- Authentication, session management and authorisation
- Input validation and injection
- Business-logic abuse
- Configuration and deployment review

Findings were verified manually; no automated scanner output is reported without confirmation.`,
  });

  // Project-level variables: entered once, then filled into every template import.
  for (const variable of [
    { name: 'target', value: 'https://shop.northwind.example', description: 'Primary in-scope host' },
    { name: 'parameter', value: 'q', description: 'Most frequently vulnerable parameter' },
    { name: 'client', value: 'Northwind Retail' },
  ]) {
    await upsertVariable({ assessmentId: assessment.id, ...variable });
  }

  const scope = [];
  for (const [index, item] of [
    { asset: 'https://shop.northwind.example', kind: 'Web application', inScope: true },
    { asset: 'https://api.northwind.example/v2', kind: 'REST API', inScope: true },
    { asset: '203.0.113.0/28', kind: 'Network range', inScope: true },
    { asset: 'https://legacy.northwind.example', kind: 'Web application', inScope: false, notes: 'Decommissioned during the engagement window.' },
  ].entries()) {
    scope.push(await addScopeItem({ assessmentId: assessment.id, sortOrder: index, ...item }));
  }

  const sqli = await createFinding({
    assessmentId: assessment.id,
    type: 'EXTERNAL_WEB_APP',
    title: 'SQL Injection in product search parameter',
    severity: 'CRITICAL',
    status: 'CONFIRMED',
    cweId: 'CWE-89',
    cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H',
    owner: 'Platform Team',
    description: `The \`q\` parameter of \`GET /search\` is concatenated into a SQL statement without parameterisation.

Submitting \`' UNION SELECT email, password_hash FROM users -- \` returned rows from the \`users\` table rendered into the product grid. The endpoint requires no authentication.`,
    impact: `An unauthenticated attacker can read the entire application database, including the \`users\` table with bcrypt password hashes and the \`orders\` table with customer addresses.

The database role also holds \`CREATE\` privileges, so the same access permits writing to the schema.`,
    remediation: `1. Convert the search query to a parameterised statement.
2. Reduce the application database role to \`SELECT\`/\`INSERT\`/\`UPDATE\` on the tables it needs.
3. Force a password reset for all users, treating the hashes as exposed.
4. Review database logs for prior exploitation of this parameter.`,
    references: [
      { title: 'OWASP SQL Injection Prevention Cheat Sheet', url: 'https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html' },
    ],
    customFields: {
      kind: 'PENTEST',
      targets: ['https://shop.northwind.example/search'],
      attackVector: 'Unauthenticated HTTP GET',
      exploitability: 'PROVEN',
      stepsToReproduce: `1. Browse to \`https://shop.northwind.example/search?q=widget\`.
2. Replace the query string with:

\`\`\`
?q=widget%27%20UNION%20SELECT%20email%2C%20password_hash%20FROM%20users%20--%20
\`\`\`

3. Observe email addresses and bcrypt hashes rendered in the results grid.`,
    },
    scopeItemIds: scope[0] ? [scope[0].id] : [],
  });

  await createFinding({
    assessmentId: assessment.id,
    type: 'EXTERNAL_WEB_APP',
    title: 'IDOR allows retrieval of arbitrary customer orders',
    severity: 'HIGH',
    status: 'CONFIRMED',
    cweId: 'CWE-639',
    cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:N',
    description:
      '`GET /api/v2/orders/{id}` authorises on session validity alone. Requesting an order belonging to another account returned that order in full, including the delivery address and the last four digits of the payment card. Order identifiers are sequential.',
    impact:
      'Any registered user can enumerate and read every order in the system. With sequential identifiers this is a complete customer-data extract, achievable in minutes.',
    remediation:
      '1. Check order ownership server-side before returning the record.\n2. Move the check into shared middleware so no endpoint can omit it.\n3. Add regression tests asserting a 404 for cross-account access.',
    customFields: {
      kind: 'PENTEST',
      targets: ['https://api.northwind.example/v2/orders/{id}'],
      attackVector: 'Authenticated HTTP GET',
      exploitability: 'PROVEN',
    },
    scopeItemIds: scope[1] ? [scope[1].id] : [],
  });

  await createFinding({
    assessmentId: assessment.id,
    type: 'EXTERNAL_WEB_APP',
    title: 'Session cookie missing HttpOnly and Secure attributes',
    severity: 'MEDIUM',
    status: 'CONFIRMED',
    cweId: 'CWE-1004',
    cvssVector: 'CVSS:3.1/AV:N/AC:H/PR:N/UI:R/S:U/C:H/I:N/A:N',
    description:
      'The `sid` session cookie is set without `HttpOnly` or `Secure`. It is therefore readable from JavaScript and transmitted over plaintext HTTP if a request is ever downgraded.',
    impact:
      'Any cross-site scripting flaw becomes a session-theft primitive rather than a contained issue, and the cookie can leak over a downgraded connection.',
    remediation:
      'Set `HttpOnly`, `Secure` and `SameSite=Lax` on the session cookie, and enable HSTS on the domain.',
    customFields: {
      kind: 'PENTEST',
      targets: ['https://shop.northwind.example'],
      attackVector: 'Client-side',
      exploitability: 'PROVEN',
    },
  });

  await createFinding({
    assessmentId: assessment.id,
    type: 'EXTERNAL_WEB_APP',
    title: 'Verbose stack traces returned on API error',
    severity: 'LOW',
    status: 'REMEDIATED',
    cweId: 'CWE-209',
    description:
      'Malformed requests to `/api/v2/checkout` return an unhandled exception with a full stack trace, framework version and absolute file paths.',
    impact:
      'Discloses internal implementation detail that shortens reconnaissance for an attacker. No direct data exposure was observed.',
    remediation:
      'Return a generic error body and log the detail server-side. Disable debug output in the production build.',
    customFields: { kind: 'PENTEST', targets: ['https://api.northwind.example/v2/checkout'], exploitability: 'PROVEN' },
  });

  await createFinding({
    assessmentId: assessment.id,
    type: 'EXTERNAL_NETWORK',
    title: 'TLS 1.0 and 1.1 remain enabled on the load balancer',
    severity: 'INFORMATIONAL',
    status: 'ACCEPTED_RISK',
    description:
      'The edge load balancer still negotiates TLS 1.0 and 1.1. No client population was identified that requires them.',
    impact:
      'Legacy protocol versions carry known weaknesses. No practical exploitation path was demonstrated against this configuration during testing.',
    remediation: 'Disable TLS 1.0/1.1 at the load balancer, leaving TLS 1.2 and 1.3 enabled.',
    customFields: {
      kind: 'NETWORK',
      hosts: ['203.0.113.10'],
      port: 443,
      protocol: 'TCP',
      service: 'nginx',
      serviceVersion: '1.24.0',
      cveIds: [],
      exploitability: 'THEORETICAL',
      proofCommand: 'nmap --script ssl-enum-ciphers -p443 203.0.113.10',
    },
  });

  return { assessment, sqli };
}

async function seedThreatModel() {
  const assessment = await createAssessment({
    title: 'Payment Orchestration Service — Threat Model',
    clientOrProjectName: 'Internal Platform',
    type: 'THREAT_MODEL',
    status: 'IN_PROGRESS',
    leadAssessor: 'Alex Morgan',
    startDate: '2026-08-25',
    findingRefPrefix: 'TM',
    scopeSummary:
      'STRIDE review of the payment orchestration service, its message broker, and the trust boundary between the public API tier and the settlement worker.',
    methodologySummary:
      'Data-flow diagram decomposition followed by per-element STRIDE enumeration. Severity is derived from a 5x5 likelihood/impact matrix rather than assigned by hand.',
  });

  await addScopeItem({
    assessmentId: assessment.id,
    asset: 'payments-orchestrator (DFD-2)',
    kind: 'Service',
    sortOrder: 0,
  });
  await addScopeItem({
    assessmentId: assessment.id,
    asset: 'settlement-queue (DFD-2 → DFD-4)',
    kind: 'Message broker',
    sortOrder: 1,
  });

  await createFinding({
    assessmentId: assessment.id,
    title: 'Settlement queue messages are unsigned, permitting tampering',
    severity: 'HIGH',
    status: 'CONFIRMED',
    cweId: 'CWE-345',
    description:
      'Messages crossing from the API tier to the settlement worker carry no integrity protection. The worker acts on any well-formed message, and the broker grants workspace-wide write access to every service account.',
    impact:
      'A service compromised anywhere in the workspace can inject settlement instructions the worker will execute. Because messages carry no verifiable origin, the resulting transactions cannot be attributed after the fact.',
    remediation:
      '1. Sign messages at the producer and verify before the worker acts.\n2. Scope broker credentials per topic.\n3. Add a sequence number so replays are detectable.',
    customFields: {
      kind: 'THREAT_MODEL',
      stride: ['TAMPERING', 'REPUDIATION'],
      threatActor: 'Compromised internal service account',
      trustBoundary: 'API tier → settlement worker',
      dfdReference: 'DFD-2 → DFD-4',
      likelihood: 'POSSIBLE',
      impactRating: 'SEVERE',
      mitigationStatus: 'UNMITIGATED',
    },
  });

  await createFinding({
    assessmentId: assessment.id,
    title: 'Settlement audit log is writable by the service it records',
    severity: 'MEDIUM',
    status: 'CONFIRMED',
    description:
      'The settlement worker holds update and delete permissions on the audit table it writes to, so a compromise of the worker can erase its own trail.',
    impact:
      'Repudiation: post-incident reconstruction becomes unreliable because the only record of settlement activity can be altered by the component under investigation.',
    remediation:
      'Grant the worker insert-only permission on the audit table and ship entries to append-only storage outside its trust boundary.',
    customFields: {
      kind: 'THREAT_MODEL',
      stride: ['REPUDIATION'],
      threatActor: 'Compromised settlement worker',
      trustBoundary: 'settlement worker → audit store',
      dfdReference: 'DFD-4 → DFD-6',
      likelihood: 'UNLIKELY',
      impactRating: 'MAJOR',
      mitigationStatus: 'PLANNED',
    },
  });

  return assessment;
}

async function seedCodeReview() {
  const assessment = await createAssessment({
    title: 'checkout-service Secure Code Review',
    clientOrProjectName: 'Internal Platform',
    type: 'SECURE_CODE_REVIEW',
    status: 'COMPLETED',
    leadAssessor: 'Alex Morgan',
    startDate: '2026-07-14',
    endDate: '2026-07-18',
    findingRefPrefix: 'SCR',
    scopeSummary: 'Manual review of the checkout-service repository at commit 4f2a1c9, focused on the payment and coupon paths.',
  });

  await createFinding({
    assessmentId: assessment.id,
    title: 'Coupon code is interpolated into a raw SQL fragment',
    severity: 'HIGH',
    status: 'CONFIRMED',
    cweId: 'CWE-89',
    description:
      'The coupon lookup builds SQL by string concatenation from a request-controlled value. No sanitiser is applied between the handler and the query builder.',
    impact:
      'Request-controlled data reaches the SQL engine, exposing the checkout database to injection. The coupon endpoint is reachable by any authenticated customer.',
    remediation:
      'Replace the template literal with a bound parameter and add a static analysis rule for raw SQL construction in this package.',
    customFields: {
      kind: 'SECURE_CODE_REVIEW',
      repoUrl: 'https://internal.example/platform/checkout-service',
      ref: '4f2a1c9',
      filePath: 'src/coupons/repository.ts',
      lineStart: 42,
      lineEnd: 48,
      language: 'typescript',
      source: 'req.body.couponCode',
      sink: 'db.execute(raw)',
      codeSnippet: `const rows = await db.execute(
  raw(\`select * from coupons where code = '\${couponCode}'\`),
);`,
      dataFlowNotes:
        '`couponCode` enters at `POST /checkout/coupon` and is passed unmodified through `applyCoupon()` into `repository.findByCode()`.',
    },
  });

  return assessment;
}

async function seedCompliance() {
  const assessment = await createAssessment({
    title: 'SOC 2 Type II Readiness Gap Assessment',
    clientOrProjectName: 'Northwind Retail',
    type: 'COMPLIANCE',
    status: 'IN_PROGRESS',
    leadAssessor: 'Alex Morgan',
    startDate: '2026-09-01',
    findingRefPrefix: 'AUD',
    scopeSummary: 'Readiness review against the SOC 2 Trust Services Criteria for the Security category.',
  });

  await createFinding({
    assessmentId: assessment.id,
    title: 'MFA not enforced for administrative console access',
    severity: 'HIGH',
    status: 'CONFIRMED',
    description:
      'Administrative access to the production console is granted on a password alone. No compensating network restriction is in place.',
    impact:
      'A single credential compromise yields administrative access. This is an exception against CC6.1 and would be reported by the auditor.',
    remediation:
      'Enforce phishing-resistant MFA for all administrative accounts and retain enforcement evidence covering the full audit period.',
    customFields: {
      kind: 'COMPLIANCE',
      framework: 'SOC2',
      controlId: 'CC6.1',
      controlTitle: 'Logical access security measures',
      auditStatus: 'NON_COMPLIANT',
      gapDescription: 'No MFA policy exists for the production console; 14 of 14 administrative accounts are single-factor.',
      evidenceRequested: 'IdP policy export and a screenshot of enforced enrolment for all admin accounts.',
    },
  });

  return assessment;
}

/**
 * A closed engagement: delivered, archived, read-only. Seeded so the Archived tab is
 * populated and the read-only behaviour is visible without waiting for a real project
 * to finish.
 */
async function seedArchived() {
  const assessment = await createAssessment({
    title: 'FY25 Internal Network Assessment',
    clientOrProjectName: 'Northwind Retail',
    type: 'INTERNAL_NETWORK',
    activityTypes: ['INTERNAL_NETWORK', 'WIRELESS', 'SOCIAL_ENGINEERING'],
    status: 'COMPLETED',
    leadAssessor: 'Alex Morgan',
    startDate: '2026-03-02',
    endDate: '2026-03-13',
    findingRefPrefix: 'INT',
    clientContacts: [
      {
        name: 'Dana Whitfield',
        role: 'PRIMARY',
        jobTitle: 'Head of Information Security',
        email: 'd.whitfield@northwind.example',
      },
    ],
    scopeSummary:
      'Authenticated internal network assessment from a standard corporate build, plus a wireless survey of the London office and one phishing campaign.',
    methodologySummary:
      'Internal testing from a domain-joined workstation, a wireless survey of the office floor, and a single email phishing campaign against a sample of staff.',
  });

  await createFinding({
    assessmentId: assessment.id,
    type: 'INTERNAL_NETWORK',
    title: 'SMB signing not enforced on domain controllers',
    severity: 'HIGH',
    status: 'REMEDIATED',
    description:
      'Both domain controllers accept unsigned SMB sessions, permitting relay of authentication attempts to obtain privileged access.',
    impact:
      'An attacker on the internal network can relay coerced authentication to a domain controller and act as the coerced account.',
    remediation:
      'Enforce SMB signing via Group Policy on all domain controllers and member servers, then confirm with a rescan.',
    customFields: {
      kind: 'NETWORK',
      hosts: ['10.20.0.11', '10.20.0.12'],
      port: 445,
      protocol: 'TCP',
      service: 'SMB',
      cveIds: [],
      exploitability: 'PROVEN',
      proofCommand: 'nmap --script smb2-security-mode -p445 10.20.0.11',
    },
  });

  await createFinding({
    assessmentId: assessment.id,
    type: 'SOCIAL_ENGINEERING',
    title: 'Phishing campaign harvested credentials from 11 staff',
    severity: 'HIGH',
    status: 'REMEDIATED',
    description:
      'A single pretext email offering a payroll correction was sent to 120 staff. Eleven recipients submitted credentials to the cloned portal; two reported it to the security team.',
    impact:
      'Eleven working credential pairs were obtained within four hours. Without MFA these were sufficient for remote access to the corporate VPN.',
    remediation:
      '1. Complete the phishing-resistant MFA rollout.\n2. Brief the affected staff and rotate their credentials.\n3. Promote the reporting button — the two reports arrived before the campaign finished.',
    customFields: {
      kind: 'SOCIAL',
      campaign: 'Payroll correction',
      channel: 'EMAIL',
      pretext: 'Urgent payroll correction requiring re-authentication',
      targeted: 120,
      delivered: 118,
      opened: 74,
      clicked: 29,
      submittedCredentials: 11,
      reportedToSecurity: 2,
      outcome:
        'Eleven credential pairs captured; VPN access confirmed with one set before the campaign was stopped.',
    },
  });

  await createFinding({
    assessmentId: assessment.id,
    type: 'WIRELESS',
    title: 'Guest wireless network bridges to the corporate VLAN',
    severity: 'MEDIUM',
    status: 'REMEDIATED',
    description:
      'The guest SSID is not isolated: a client associated to it could reach hosts on the corporate VLAN.',
    impact:
      'Anyone within radio range of the office can reach internal services without a corporate credential.',
    remediation: 'Place the guest SSID on an isolated VLAN with egress only to the internet.',
    customFields: {
      kind: 'WIRELESS',
      ssid: 'Northwind-Guest',
      bssid: 'a4:5e:60:c1:22:0f',
      encryption: 'OPEN',
      channel: 6,
      attack: 'Associated to the guest SSID and scanned the corporate range',
      location: 'London office, 2nd floor',
      exploitability: 'PROVEN',
    },
  });

  const report = await createReport({
    assessmentId: assessment.id,
    title: 'FY25 Internal Network Assessment — Report',
    version: '1.0',
    watermark: null,
  });
  await updateReport({
    id: report.id,
    status: 'FINAL',
    executiveSummary:
      'All findings from the FY25 internal assessment were remediated and retested. This report is issued as the final record of the engagement.',
  });

  await archiveAssessment(assessment.id);
  return assessment;
}

async function main() {
  console.log('Resetting database…');
  await reset();

  console.log('Seeding knowledge base…');
  const templateCount = await seedKnowledgeBase();

  console.log('Seeding assessments…');
  const { assessment: pentest, sqli } = await seedPentest();
  const threatModel = await seedThreatModel();
  const codeReview = await seedCodeReview();
  const compliance = await seedCompliance();
  const archived = await seedArchived();

  console.log('Saving a finding back to the knowledge base…');
  // The reverse of import: an assessor writes a finding once, parameterises the
  // target-specific literals, and the next engagement reuses the prose.
  const saved = await createTemplateFromFinding({
    findingId: sqli.id,
    title: 'SQL Injection in {{parameter}} (from PT-001)',
    tags: ['injection', 'saved-from-finding'],
    parameterize: [
      { literal: 'https://shop.northwind.example/search', variable: 'searchUrl', label: 'Search endpoint' },
      { literal: 'q', variable: 'parameter', label: 'Vulnerable parameter' },
      { literal: 'users', variable: 'table', label: 'Disclosed table', required: false },
    ],
    saveLiteralsAsProjectVariables: false,
  });

  console.log('Seeding report templates…');
  const standard = await upsertReportTemplate({
    name: 'Standard Client Report',
    assessmentType: null,
    sectionsConfig: DEFAULT_SECTIONS,
    headerFooterConfig: { ...DEFAULT_HEADER_FOOTER, footerText: 'Northwind Retail — Security Assessment' },
    isDefault: true,
  });

  await upsertReportTemplate({
    name: 'Technical Findings Only',
    assessmentType: 'PENTEST',
    sectionsConfig: [
      { kind: 'COVER', title: 'Technical Findings' },
      {
        kind: 'FINDINGS',
        title: 'Findings',
        includeEvidence: true,
        groupBy: 'SEVERITY',
        pageBreakBetweenFindings: false,
      },
      { kind: 'APPENDIX_EVIDENCE', title: 'Appendix: Evidence' },
    ],
    headerFooterConfig: DEFAULT_HEADER_FOOTER,
  });

  console.log('Seeding report…');
  const report = await createReport({
    assessmentId: pentest.id,
    reportTemplateId: standard.id,
    title: 'Q3 External Web Application Assessment — Report',
    version: '1.0',
    watermark: 'CONFIDENTIAL — DRAFT',
  });

  await updateReport({
    id: report.id,
    executiveSummary: `Northwind Retail engaged us to assess the customer-facing storefront and its supporting APIs between 10 and 21 August 2026. Testing identified **one critical** and **one high** severity issue that together permit full disclosure of the customer database.

The critical finding is an unauthenticated SQL injection in the product search endpoint, which returned credential hashes during testing. The high severity finding allows any registered customer to enumerate every order in the system.

Both stem from missing server-side validation rather than from infrastructure weakness, and both are correctable with well-understood changes. We recommend addressing PT-001 before the next release and treating the exposed password hashes as compromised.`,
  });

  console.log('\nSeed complete:');
  console.log(`  knowledge base templates : ${templateCount + 1} (1 saved from a finding)`);
  console.log(
    `  saved template variables : ${saved.template.variables.map((v) => v.name).join(', ')} ` +
      `(${Object.entries(saved.replacements)
        .map(([name, count]) => `${name}×${count}`)
        .join(', ')} substitutions)`,
  );
  console.log(`  assessments              : 5 (1 archived)`);
  console.log(`  report                   : /reports/${report.id}/preview`);
  console.log(`  pentest workspace        : /assessments/${pentest.id}`);
  console.log(
    `  other assessments        : ${[threatModel.id, codeReview.id, compliance.id].join(', ')}`,
  );
  console.log(`  archived project         : ${archived.id}`);
}

main()
  .catch((error) => {
    console.error('\nSeed failed:', error);
    process.exitCode = 1;
  })
  .finally(closePool);
