/**
 * Builds one showcase project that exercises every feature end to end: a multi-activity
 * scope, findings of all five types, project variables, a knowledge-base import that
 * resolves those variables, real evidence images, a retest, and a complete report.
 *
 * Additive — it does not truncate anything, so it can be run alongside the seed.
 *
 *   npm run example          (host, against the containerised Postgres)
 *   npm run docker:example   (inside the app container)
 */
import sharp from 'sharp';
import { addScopeItem, createAssessment } from '@/lib/services/assessments';
import { createFinding, retestFinding, updateFinding } from '@/lib/services/findings';
import { attachEvidence } from '@/lib/services/evidence';
import { importTemplateToFinding, listTemplates } from '@/lib/services/knowledge-base';
import { upsertVariable } from '@/lib/services/project-config';
import {
  createReport,
  listReportTemplates,
  setReportFindings,
  updateReport,
} from '@/lib/services/reports';
import { closePool } from '@/db/client';

/**
 * Renders a plausible terminal/response screenshot as a PNG. Real evidence bytes matter
 * here: they go through the same sniffing, EXIF-stripping and hashing pipeline as an
 * assessor's upload, so the example proves that path rather than faking it.
 */
async function screenshot(title: string, lines: string[]): Promise<Buffer> {
  const width = 880;
  const height = 60 + lines.length * 22 + 20;
  const escape = (value: string) =>
    value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect width="100%" height="100%" fill="#0f172a"/>
    <rect width="100%" height="34" fill="#1e293b"/>
    <circle cx="18" cy="17" r="5" fill="#ef4444"/>
    <circle cx="36" cy="17" r="5" fill="#eab308"/>
    <circle cx="54" cy="17" r="5" fill="#22c55e"/>
    <text x="76" y="22" font-family="Helvetica" font-size="13" fill="#94a3b8">${escape(title)}</text>
    ${lines
      .map(
        (line, index) =>
          `<text x="18" y="${62 + index * 22}" font-family="Courier New, monospace" font-size="14" fill="${
            line.startsWith('$') ? '#38bdf8' : line.includes('|') ? '#fca5a5' : '#e2e8f0'
          }">${escape(line)}</text>`,
      )
      .join('\n')}
  </svg>`;

  return sharp(Buffer.from(svg)).png().toBuffer();
}

async function main() {
  console.log('Creating example project…\n');

  const project = await createAssessment({
    title: 'Acme Payments Platform — Full Security Review',
    clientOrProjectName: 'Acme Corp',
    type: 'EXTERNAL_WEB_APP',
    // One review, six disciplines — the shape this tool exists for.
    activityTypes: [
      'EXTERNAL_WEB_APP',
      'EXTERNAL_NETWORK',
      'GRAYBOX_TEST',
      'THREAT_MODEL',
      'SECURE_CODE_REVIEW',
      'COMPLIANCE',
    ],
    // Report delivered; some fixes are in and being verified.
    status: 'RETEST',
    leadAssessor: 'Alex Morgan',
    startDate: '2026-08-24',
    endDate: '2026-09-04',
    findingRefPrefix: 'ACME',
    clientContacts: [
      {
        name: 'Priya Raman',
        role: 'PRIMARY',
        jobTitle: 'Chief Information Security Officer',
        email: 'p.raman@acme.example',
        phone: '+1 415 555 0142',
      },
      {
        name: 'Tom Bergstrom',
        role: 'TECHNICAL',
        jobTitle: 'Staff Engineer, Payments Platform',
        email: 't.bergstrom@acme.example',
      },
      {
        name: 'Alicia Gomes',
        role: 'EXECUTIVE',
        jobTitle: 'VP Engineering',
        email: 'a.gomes@acme.example',
        notes: 'Executive summary only.',
      },
    ],
    scopeSummary: `Combined assessment of the Acme payments platform covering the customer-facing checkout, the internal settlement service, the payments repository, and the SOC 2 control set for the Security category.

Denial-of-service testing, physical security and social engineering were excluded by written agreement. Testing against production was limited to read-only requests after 18:00 UTC.`,
    methodologySummary: `Five workstreams ran in parallel over ten working days:

1. **Black-box penetration testing** of the public checkout surface, following the OWASP Web Security Testing Guide.
2. **Graybox testing** with issued credentials, an API specification and an architecture diagram.
3. **Threat modelling** of the settlement data flows using STRIDE decomposition, with severity derived from a 5×5 likelihood × impact matrix.
4. **Secure code review** of the payments repository at a fixed commit, focused on the authorisation and money-movement paths.
5. **Compliance gap review** against the SOC 2 Trust Services Criteria.

Every finding in this report was reproduced manually. No unverified scanner output is included.`,
  });
  console.log(`  project      ${project.id}`);

  // Project variables: entered once, then filled into every template import.
  for (const variable of [
    { name: 'target', value: 'https://checkout.acme.example', description: 'Primary in-scope host' },
    { name: 'parameter', value: 'promoCode', description: 'Parameter under test' },
    { name: 'client', value: 'Acme Corp' },
    { name: 'system', value: 'the payments platform' },
  ]) {
    await upsertVariable({ assessmentId: project.id, ...variable });
  }
  console.log('  variables    target, parameter, client, system');

  const scope = [];
  for (const [index, item] of [
    { asset: 'https://checkout.acme.example', kind: 'Web application', inScope: true },
    { asset: 'https://api.acme.example/payments/v3', kind: 'REST API', inScope: true },
    { asset: 'settlement-service (internal)', kind: 'Service', inScope: true },
    { asset: 'github.com/acme/payments-api @ 9c4e1f7', kind: 'Repository', inScope: true },
    {
      asset: 'https://legacy-checkout.acme.example',
      kind: 'Web application',
      inScope: false,
      notes: 'Excluded — scheduled for decommission in Q4.',
    },
  ].entries()) {
    scope.push(await addScopeItem({ assessmentId: project.id, sortOrder: index, ...item }));
  }
  console.log(`  scope items  ${scope.length}`);

  // ---------------------------------------------------------------- PENTEST
  const sqli = await createFinding({
    assessmentId: project.id,
    type: 'EXTERNAL_WEB_APP',
    title: 'Unauthenticated SQL injection in the promo code parameter',
    severity: 'CRITICAL',
    status: 'CONFIRMED',
    owner: 'Payments Platform Team',
    cweId: 'CWE-89',
    cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H',
    description: `The \`promoCode\` parameter of \`POST /checkout/apply-promo\` is concatenated directly into a SQL statement. The endpoint is reachable **without authentication** as part of the guest checkout flow.

Submitting a \`UNION SELECT\` payload returned rows from the \`customers\` table rendered into the JSON error body. Time-based probes confirmed the payload reaches the database engine rather than being filtered at the edge.`,
    impact: `An unauthenticated attacker on the internet can read the entire checkout database. During testing this included:

- \`customers\` — email addresses, billing addresses, bcrypt password hashes
- \`orders\` — full order history with the last four digits of payment cards
- \`promo_codes\` — unreleased discount campaigns

The application's database role also holds \`CREATE\` and \`UPDATE\` privileges on the schema, so the same access permits modification of order and pricing data, not just disclosure.`,
    remediation: `1. Replace the concatenated statement in \`PromoRepository.applyCode()\` with a parameterised query. This is the single change that closes the vulnerability.
2. Reduce the application's database role to \`SELECT\`, \`INSERT\` and \`UPDATE\` on only the tables it uses; revoke DDL rights.
3. Treat all customer password hashes as exposed and force a reset.
4. Review database audit logs for the period preceding the assessment for evidence of prior exploitation of this parameter.
5. Add an authorisation and input-validation regression test for this endpoint.`,
    references: [
      {
        title: 'OWASP SQL Injection Prevention Cheat Sheet',
        url: 'https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html',
      },
      { title: 'CWE-89: SQL Injection', url: 'https://cwe.mitre.org/data/definitions/89.html' },
    ],
    customFields: {
      kind: 'PENTEST',
      targets: ['https://checkout.acme.example/checkout/apply-promo'],
      attackVector: 'Unauthenticated HTTP POST from the internet',
      exploitability: 'PROVEN',
      stepsToReproduce: `1. Begin a guest checkout at \`https://checkout.acme.example\`.
2. Submit the promo code form, intercepting the request.
3. Replace the \`promoCode\` value with:

\`\`\`
' UNION SELECT email, password_hash, NULL, NULL FROM customers --
\`\`\`

4. Observe customer email addresses and bcrypt hashes returned in the \`invalidCodes\` array of the JSON response.

Note the trailing space after \`--\`, which is required for the comment to terminate correctly on MySQL.`,
    },
    scopeItemIds: scope[0] ? [scope[0].id] : [],
  });

  await attachEvidence(
    { findingId: sqli.id, caption: 'UNION payload returning customer hashes in the JSON response' },
    {
      bytes: await screenshot('POST /checkout/apply-promo — response', [
        '$ curl -s -X POST https://checkout.acme.example/checkout/apply-promo \\',
        '    -d "promoCode=\' UNION SELECT email, password_hash, NULL, NULL FROM customers -- "',
        '',
        '{"applied":false,"invalidCodes":[',
        '  "j.rivera@example.com | $2b$12$Kx9....yQe",',
        '  "s.okafor@example.com | $2b$12$Lm4....pZt",',
        '  "d.novak@example.com  | $2b$12$Qa7....vRn"',
        '],"total":48213}',
      ]),
      fileName: 'sqli-union-response.png',
    },
  );
  console.log(`  ${sqli.ref}    PENTEST      CRITICAL  (+1 evidence)`);

  // ------------------------------------------------------------- GRAYBOX
  const graybox = await createFinding({
    assessmentId: project.id,
    type: 'GRAYBOX_TEST',
    title: 'Refund endpoint accepts a negative amount, creating value',
    severity: 'HIGH',
    status: 'CONFIRMED',
    owner: 'Settlement Team',
    cweId: 'CWE-840',
    cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:N/I:H/A:N',
    // The vector scores 6.5 (Medium) because there is no confidentiality impact. CVSS
    // has no dimension for "creates money", so the recorded severity is raised and the
    // reason is printed in the report rather than the adjustment being silent.
    severityOverrideReason:
      'CVSS scores this 6.5 (Medium) as it carries no confidentiality impact. Raised to High: the flaw permits direct, unbounded creation of value by any legitimate merchant, and the resulting ledger entry is indistinguishable from a valid refund.',
    description: `\`POST /payments/v3/refunds\` validates that the refund amount does not exceed the original charge, but does not validate that it is positive.

Submitting \`amount: -50000\` with a standard merchant token produced a settlement instruction that **credited** the merchant balance rather than debiting it. The instruction was accepted by the settlement worker and appeared in the ledger as a completed refund.

This was found with issued merchant credentials and the API specification; it is not reachable anonymously, but every merchant account can reach it.`,
    impact: `Any authenticated merchant can inflate their own balance arbitrarily. This is direct financial loss, not information disclosure, and it does not require a compromised account — only a legitimate one.

The ledger records the transaction as a normal refund, so detection depends on reconciliation rather than on alerting.`,
    remediation: `1. Reject non-positive amounts at the API boundary and again in the settlement worker; a single boundary check is insufficient when the worker can be reached by other producers.
2. Add an invariant to the ledger that refuses a refund whose signed amount would increase a merchant balance.
3. Reconcile the ledger for the assessment window and for the preceding quarter.`,
    references: [
      {
        title: 'OWASP Business Logic Testing',
        url: 'https://owasp.org/www-project-web-security-testing-guide/',
      },
    ],
    customFields: {
      kind: 'GRAYBOX_TEST',
      targets: ['https://api.acme.example/payments/v3/refunds'],
      accessLevel: 'STANDARD_USER',
      providedArtifacts: ['CREDENTIALS', 'API_SPECIFICATION', 'ARCHITECTURE_DIAGRAM'],
      attackVector: 'Authenticated merchant API call',
      exploitability: 'PROVEN',
      stepsToReproduce: `1. Authenticate with the issued merchant token.
2. Create a charge of 100.00 and note its \`chargeId\`.
3. Request a refund with a negative amount:

\`\`\`http
POST /payments/v3/refunds
Authorization: Bearer <merchant-token>
Content-Type: application/json

{"chargeId":"ch_9f2a...","amount":-50000,"currency":"USD"}
\`\`\`

4. Observe \`202 Accepted\`, and a merchant balance increased by 500.00 after settlement.`,
    },
    scopeItemIds: scope[1] ? [scope[1].id] : [],
  });

  await attachEvidence(
    { findingId: graybox.id, caption: 'Negative refund accepted; merchant balance increased' },
    {
      bytes: await screenshot('POST /payments/v3/refunds — negative amount', [
        '$ http POST api.acme.example/payments/v3/refunds \\',
        '    chargeId=ch_9f2a71 amount:=-50000 currency=USD',
        '',
        'HTTP/1.1 202 Accepted',
        '{"refundId":"re_4c81b0","status":"pending","amount":-50000}',
        '',
        '$ http GET api.acme.example/payments/v3/balance',
        '{"available":  "+500.00",  "previous": "0.00"}   <-- value created',
      ]),
      fileName: 'negative-refund.png',
    },
  );
  console.log(`  ${graybox.ref}   GRAYBOX      HIGH      (+1 evidence)`);

  // --------------------------------------------------------- THREAT MODEL
  const threat = await createFinding({
    assessmentId: project.id,
    type: 'THREAT_MODEL',
    title: 'Settlement queue messages are unsigned, permitting tampering and repudiation',
    severity: 'HIGH',
    status: 'CONFIRMED',
    owner: 'Platform Architecture',
    cweId: 'CWE-345',
    description: `Messages crossing from the payments API tier to the settlement worker carry no integrity protection. The worker acts on any structurally valid message, and the broker grants workspace-wide publish rights to every service account rather than per-topic rights.

The trust boundary between the API tier and the settlement worker is therefore asserted by network placement alone.`,
    impact: `A service compromised anywhere in the workspace — including low-trust components such as the notification mailer — can inject settlement instructions that the worker will execute against real money.

Because messages carry no verifiable origin, a resulting transaction cannot be attributed after the fact, so post-incident reconstruction would not be able to distinguish forged instructions from legitimate ones.`,
    remediation: `1. Sign messages at the producer and verify the signature in the worker before acting on the payload.
2. Scope broker credentials per topic; the mailer has no reason to hold publish rights on the settlement topic.
3. Include a monotonic sequence number or nonce so replayed messages are detectable.
4. Record the verified producer identity in the settlement audit trail.`,
    references: [
      {
        title: 'Microsoft STRIDE threat categories',
        url: 'https://learn.microsoft.com/en-us/azure/security/develop/threat-modeling-tool-threats',
      },
    ],
    customFields: {
      kind: 'THREAT_MODEL',
      stride: ['TAMPERING', 'REPUDIATION', 'ELEVATION_OF_PRIVILEGE'],
      threatActor: 'Compromised internal service account',
      trustBoundary: 'payments API tier → settlement worker',
      dfdReference: 'DFD-2 → DFD-4',
      likelihood: 'POSSIBLE',
      impactRating: 'SEVERE',
      mitigationStatus: 'UNMITIGATED',
    },
    scopeItemIds: scope[2] ? [scope[2].id] : [],
  });
  console.log(`  ${threat.ref}   THREAT_MODEL HIGH      (derived from likelihood × impact)`);

  // ---------------------------------------------------- SECURE CODE REVIEW
  const codeReview = await createFinding({
    assessmentId: project.id,
    type: 'SECURE_CODE_REVIEW',
    title: 'Merchant identifier is taken from the request body in the payout path',
    severity: 'HIGH',
    status: 'CONFIRMED',
    owner: 'Payments Platform Team',
    cweId: 'CWE-639',
    description: `\`createPayout()\` reads \`merchantId\` from the request body rather than from the authenticated session. The authorisation check that follows validates the *supplied* identifier against the payout account, so both sides of the comparison are attacker-controlled.

No sanitiser or ownership assertion exists between the handler entry point and the money-movement call.`,
    impact: `An authenticated merchant can direct another merchant's payout to their own account by substituting the identifier. The code path reaches settlement, so this is a money-movement authorisation flaw rather than a data-access one.`,
    remediation: `1. Derive \`merchantId\` from the authenticated principal and ignore any value in the request body.
2. Move the ownership assertion into the shared authorisation middleware so no handler can omit it.
3. Add a static analysis rule flagging \`req.body.merchantId\` reads in this package.`,
    references: [
      { title: 'CWE-639: Authorization Bypass Through User-Controlled Key', url: 'https://cwe.mitre.org/data/definitions/639.html' },
    ],
    customFields: {
      kind: 'SECURE_CODE_REVIEW',
      repoUrl: 'https://github.com/acme/payments-api',
      ref: '9c4e1f7',
      filePath: 'src/payouts/service.ts',
      lineStart: 118,
      lineEnd: 131,
      language: 'typescript',
      source: 'req.body.merchantId',
      sink: 'settlement.createPayout()',
      codeSnippet: `export async function createPayout(req: Request) {
  // merchantId is attacker-controlled, and is then used on *both* sides
  // of the authorisation check below.
  const { merchantId, amount, destination } = req.body;

  const account = await accounts.findByMerchant(merchantId);
  if (account.merchantId !== merchantId) {
    throw new Forbidden();          // always true — compares input to itself
  }

  return settlement.createPayout({ merchantId, amount, destination });
}`,
      dataFlowNotes: `\`merchantId\` enters at \`POST /payouts\` and is passed unmodified through \`createPayout()\` into \`settlement.createPayout()\`. The guard on line 124 compares the supplied value against a record looked up *by that same value*, so it can never fail.

The authenticated principal is available as \`req.auth.merchantId\` and is never consulted.`,
    },
    scopeItemIds: scope[3] ? [scope[3].id] : [],
  });

  await attachEvidence(
    { findingId: codeReview.id, caption: 'Tainted identifier reaching the payout call' },
    {
      bytes: await screenshot('src/payouts/service.ts @ 9c4e1f7', [
        '118  const { merchantId, amount, destination } = req.body;',
        '119',
        '120  const account = await accounts.findByMerchant(merchantId);',
        '121  if (account.merchantId !== merchantId) {',
        '122    throw new Forbidden();   | tautology — never throws',
        '123  }',
        '124',
        '125  return settlement.createPayout({ merchantId, amount, destination });',
      ]),
      fileName: 'payout-taint-flow.png',
    },
  );
  console.log(`  ${codeReview.ref}   CODE_REVIEW  HIGH      (+1 evidence)`);

  // ------------------------------------------------------------ COMPLIANCE
  const compliance = await createFinding({
    assessmentId: project.id,
    type: 'COMPLIANCE',
    title: 'Quarterly access reviews were not evidenced for the production console',
    severity: 'MEDIUM',
    status: 'CONFIRMED',
    owner: 'Security Governance',
    description: `The access management policy requires a quarterly review of production console entitlements with a named approver. No completed review artefacts were produced for the audit period.

Interviews indicated reviews are performed informally in a shared channel; no record identifying the reviewer, the date, or the decisions was retained.`,
    impact: `The control is documented but unevidenced, which an auditor treats as not operating. In practice entitlements accumulate: 6 of 21 console accounts examined belonged to staff who had changed role during the period and no longer required production access.`,
    remediation: `1. Run a quarterly entitlement review for the production console with a named approver and a retained record of reviewer, date and decisions.
2. Automate the entitlement extract so the review is repeatable rather than a manual exercise.
3. Remove the six identified stale entitlements and confirm removal in the next review.
4. Retain completed reviews for the full audit period, not just the current quarter.`,
    references: [
      {
        title: 'AICPA SOC 2 Trust Services Criteria',
        url: 'https://www.aicpa-cima.com/resources/download/2017-trust-services-criteria-with-revised-points-of-focus-2022',
      },
    ],
    customFields: {
      kind: 'COMPLIANCE',
      framework: 'SOC2',
      controlId: 'CC6.3',
      controlTitle: 'Access removal and modification',
      auditStatus: 'NON_COMPLIANT',
      gapDescription:
        'No completed access review records exist for the audit period. 6 of 21 console accounts retained production access after a role change.',
      evidenceRequested:
        'Completed quarterly review records for the audit period, including reviewer identity, date and per-account decisions; IdP entitlement export.',
    },
  });
  console.log(`  ${compliance.ref}   COMPLIANCE   MEDIUM`);

  // --------------------------------------------- knowledge base import flow
  const { rows: templates } = await listTemplates({ search: 'Multi-Factor', limit: 5 });
  const mfaTemplate = templates.find((row) => row.title.includes('Multi-Factor'));
  let imported = null;

  if (mfaTemplate) {
    // `{{target}}` is filled from the project variables, not typed again.
    const result = await importTemplateToFinding({
      templateId: mfaTemplate.id,
      assessmentId: project.id,
      placeholders: { target: 'the production payments console' },
    });
    imported = result.finding;
    console.log(
      `  ${imported.ref}   COMPLIANCE   ${imported.severity}      (imported from KB` +
        `${result.resolvedVariables.length ? `, ${result.resolvedVariables.length} variable(s) resolved` : ''})`,
    );
  }

  // ------------------------------------------------------ lower-severity set
  const tls = await createFinding({
    assessmentId: project.id,
    type: 'EXTERNAL_WEB_APP',
    title: 'Checkout responses omit HSTS',
    severity: 'LOW',
    status: 'CONFIRMED',
    cweId: 'CWE-319',
    // Scores 3.1 (Low), which matches the recorded severity — no override needed.
    cvssVector: 'CVSS:3.1/AV:N/AC:H/PR:N/UI:R/S:U/C:L/I:N/A:N',
    description:
      'Responses from `checkout.acme.example` do not include a `Strict-Transport-Security` header. A first visit over plaintext HTTP is therefore downgradeable before the redirect to HTTPS is followed.',
    impact:
      'An attacker positioned on the network path can intercept the initial request of a new session. Existing sessions are unaffected, and no downgrade was achieved during testing.',
    remediation:
      'Set `Strict-Transport-Security: max-age=63072000; includeSubDomains` at the edge, and submit the domain to the HSTS preload list once verified.',
    customFields: {
      kind: 'PENTEST',
      targets: ['https://checkout.acme.example'],
      exploitability: 'THEORETICAL',
    },
  });

  const verbose = await createFinding({
    assessmentId: project.id,
    type: 'EXTERNAL_WEB_APP',
    title: 'Stack traces returned on malformed API requests',
    severity: 'LOW',
    status: 'REMEDIATED',
    cweId: 'CWE-209',
    description:
      'Malformed JSON sent to `/payments/v3/charges` returned an unhandled exception including the framework version, absolute file paths and the ORM query that failed.',
    impact:
      'Discloses internal implementation detail that shortens reconnaissance. No customer data was returned in the traces observed.',
    remediation:
      'Return a generic error body and log the detail server-side. Confirm the production build disables debug output.',
    customFields: {
      kind: 'PENTEST',
      targets: ['https://api.acme.example/payments/v3/charges'],
      exploitability: 'PROVEN',
    },
  });

  // A retest pass, so the report shows verification rather than a snapshot.
  await retestFinding({
    id: verbose.id,
    retestOutcome: 'FIXED',
    retestNotes:
      'Retested on 2026-09-03 against build 1182. Malformed requests now return `{"error":"invalid_request"}` with no implementation detail. Confirmed fixed.',
    status: 'REMEDIATED',
  });

  const info = await createFinding({
    assessmentId: project.id,
    type: 'EXTERNAL_NETWORK',
    title: 'Server banner discloses the reverse proxy version',
    severity: 'INFORMATIONAL',
    status: 'ACCEPTED_RISK',
    description:
      'The `Server` response header includes the exact reverse proxy version. Acme has accepted this as a documented risk.',
    impact:
      'Minor reconnaissance value. No exploitation path was demonstrated and no unpatched vulnerability applies to the deployed version.',
    remediation: 'Suppress the version component of the `Server` header if the risk is revisited.',
    customFields: {
      kind: 'NETWORK',
      hosts: ['203.0.113.20'],
      port: 443,
      protocol: 'TCP',
      service: 'nginx',
      serviceVersion: '1.25.3',
      cveIds: [],
      exploitability: 'THEORETICAL',
      proofCommand: 'curl -sI https://checkout.acme.example | grep -i server',
    },
  });

  console.log(`  ${tls.ref}   PENTEST      LOW`);
  console.log(`  ${verbose.ref}   PENTEST      LOW       (retested — FIXED)`);
  console.log(`  ${info.ref}   PENTEST      INFO      (accepted risk)`);

  // Demonstrate that a false positive is excluded from the report rather than deleted.
  const falsePositive = await createFinding({
    assessmentId: project.id,
    type: 'EXTERNAL_WEB_APP',
    title: 'Suspected open redirect on the checkout return URL',
    severity: 'MEDIUM',
    status: 'DRAFT',
    description:
      'A scanner flagged `returnUrl` as an open redirect. Manual testing showed the value is validated against a per-merchant allowlist before use.',
    impact: 'None. The reported behaviour could not be reproduced.',
    remediation: 'No action required.',
    customFields: { kind: 'PENTEST', targets: ['https://checkout.acme.example'], exploitability: 'THEORETICAL' },
  });
  await updateFinding({ id: falsePositive.id, status: 'FALSE_POSITIVE' });
  console.log(`  ${falsePositive.ref}   PENTEST      MEDIUM    (false positive — excluded below)`);

  // ------------------------------------------------------------------ report
  const templatesList = await listReportTemplates();
  const standard = templatesList.find((row) => row.isDefault) ?? templatesList[0];

  const report = await createReport({
    assessmentId: project.id,
    reportTemplateId: standard?.id,
    title: 'Acme Payments Platform — Security Assessment Report',
    version: '1.0',
    watermark: 'CONFIDENTIAL — CLIENT COPY',
  });

  await updateReport({
    id: report.id,
    status: 'FINAL',
    distributionNote:
      'Prepared for Acme Corp. Distribution is limited to the named recipients and their nominated remediation owners.',
    executiveSummary: `Acme Corp engaged us to review the payments platform between 24 August and 4 September 2026. The review combined black-box and graybox testing, a STRIDE threat model of the settlement flows, a secure code review of the payments repository, and a SOC 2 control gap assessment.

**One critical and three high severity issues were identified.** Two of them affect money movement directly rather than data confidentiality:

- **ACME-001 (Critical)** — an unauthenticated SQL injection in the guest checkout promo code parameter returned customer password hashes during testing. This is reachable from the internet with no credentials and should be treated as the priority.
- **ACME-002 (High)** — the refund API accepts a negative amount, allowing any authenticated merchant to credit their own balance. The ledger records the result as a normal refund, so detection currently depends on reconciliation.
- **ACME-004 (High)** — the payout handler authorises against an attacker-supplied identifier, comparing the input to itself. The check can never fail.
- **ACME-003 (High)** — settlement queue messages are unsigned and the broker grants workspace-wide publish rights, so any compromised service can instruct settlement without attribution.

The common thread is authorisation and validation implemented at a single layer, in the wrong place: at the API boundary using client-supplied values, rather than against the authenticated principal and re-checked where the money moves. None of these require infrastructure change to fix.

One previously reported issue (ACME-007) was retested and confirmed fixed. One scanner-reported issue was investigated and recorded as a false positive; it is excluded from the detailed findings.

We recommend remediating ACME-001 before the next release, and treating all customer password hashes as exposed.`,
  });

  // Exclude the false positive from the delivered document.
  await setReportFindings({
    reportId: report.id,
    entries: [{ findingId: falsePositive.id, included: false, sortOrder: 99 }],
  });

  console.log(`\n  report       ${report.id} (v1.0 FINAL)`);
  console.log('\nExample project created.\n');
  console.log(`  workspace : http://127.0.0.1:3000/assessments/${project.id}`);
  console.log(`  builder   : http://127.0.0.1:3000/assessments/${project.id}/reports/${report.id}`);
  console.log(`  preview   : http://127.0.0.1:3000/reports/${report.id}/preview`);
  console.log(`  PDF       : http://127.0.0.1:3000/api/reports/${report.id}/export-pdf`);
}

main()
  .catch((error) => {
    console.error('\nFailed:', error);
    process.exitCode = 1;
  })
  .finally(closePool);
