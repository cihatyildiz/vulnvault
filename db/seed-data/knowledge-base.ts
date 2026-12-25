import type { UpsertTemplateInput } from '@/lib/validation/knowledge-base';

/**
 * Realistic starter library. Bodies use `{{placeholder}}` tokens which the import flow
 * prompts for — the point of the knowledge base is that an assessor fills in three
 * blanks instead of retyping a writeup.
 */
export const SEED_TEMPLATES: UpsertTemplateInput[] = [
  {
    title: 'SQL Injection in {{parameter}}',
    assessmentType: 'PENTEST',
    cweId: 'CWE-89',
    defaultSeverity: 'CRITICAL',
    defaultCvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H',
    descriptionTemplate: `The \`{{parameter}}\` parameter on \`{{target}}\` is concatenated directly into a SQL statement without parameterisation. Supplying \`{{payload}}\` altered the query's logic, and the application returned data outside the requesting user's scope.

The injection point is reachable **without authentication**, and the backend responded to time-based probes, confirming the payload reaches the database engine rather than being filtered downstream.`,
    impactTemplate: `An unauthenticated attacker can read, modify or delete arbitrary rows in the application database. Given the schema observed during testing, this includes credential hashes and customer records.

Depending on the database user's privileges this may extend to command execution on the database host, making it a plausible entry point for full environment compromise.`,
    remediationTemplate: `1. Replace string concatenation with parameterised queries (prepared statements) for every database call reachable from \`{{parameter}}\`.
2. Apply an allowlist validator to the parameter (expected type, length and character set) as defence in depth.
3. Reduce the application's database role to the minimum privileges it needs — it should not hold DDL rights.
4. Review database audit logs for the testing window and for evidence of prior exploitation.`,
    defaultReferences: [
      { title: 'OWASP SQL Injection Prevention Cheat Sheet', url: 'https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html' },
      { title: 'CWE-89: SQL Injection', url: 'https://cwe.mitre.org/data/definitions/89.html' },
    ],
    defaultCustomFields: { attackVector: 'Network — unauthenticated HTTP request', exploitability: 'PROVEN' },
    // Declared explicitly so the import dialog prompts with labels and help text rather
    // than bare token names scraped from the body.
    variables: [
      { name: 'target', label: 'Target URL or endpoint', type: 'URL', required: true },
      {
        name: 'parameter',
        label: 'Vulnerable parameter',
        description: 'Name of the request parameter that reaches the SQL statement.',
        type: 'TEXT',
        required: true,
      },
      {
        name: 'payload',
        label: 'Proof-of-concept payload',
        type: 'TEXT',
        required: false,
        defaultValue: "' OR 1=1 -- ",
      },
    ],
    tags: ['injection', 'owasp-a03', 'database'],
  },
  {
    title: 'Server-Side Request Forgery via {{parameter}}',
    assessmentType: 'PENTEST',
    cweId: 'CWE-918',
    defaultSeverity: 'HIGH',
    defaultCvssVector: 'CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:C/C:H/I:L/A:N',
    descriptionTemplate: `\`{{target}}\` accepts a URL in the \`{{parameter}}\` parameter and fetches it server-side without validating the destination. Pointing it at \`http://169.254.169.254/latest/meta-data/\` returned cloud instance metadata in the application response.

Redirect-based bypasses were also effective: a permitted host returning a 302 to an internal address was followed without re-validation.`,
    impactTemplate: `An attacker with a low-privileged account can reach services that are only listening on the internal network, including the cloud metadata endpoint. Retrieval of instance credentials from that endpoint would allow the attacker to act with the application's cloud role.`,
    remediationTemplate: `1. Resolve the supplied hostname and reject any address in a private, loopback, link-local or metadata range — validate the resolved IP, not the string.
2. Re-validate after every redirect, or disable redirect following entirely.
3. Restrict the fetching component egress at the network layer so only required destinations are reachable.
4. Require IMDSv2 (or the platform equivalent) so a single unauthenticated GET cannot retrieve credentials.`,
    defaultReferences: [
      { title: 'OWASP SSRF Prevention Cheat Sheet', url: 'https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html' },
    ],
    defaultCustomFields: { attackVector: 'Authenticated HTTP request', exploitability: 'PROVEN' },
    tags: ['ssrf', 'owasp-a10', 'cloud'],
  },
  {
    title: 'Insecure Direct Object Reference on {{target}}',
    assessmentType: 'PENTEST',
    cweId: 'CWE-639',
    defaultSeverity: 'HIGH',
    defaultCvssVector: 'CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:N',
    descriptionTemplate: `\`{{target}}\` authorises on authentication alone and does not check object ownership. Replacing the \`{{parameter}}\` identifier in a request from account A with an identifier belonging to account B returned account B's data with a 200 response.

Identifiers are sequential integers, so enumerating the full record set requires no guessing.`,
    impactTemplate: `Any authenticated user can read and modify every other user's records by incrementing an identifier. With sequential IDs this is trivially automatable across the entire dataset.`,
    remediationTemplate: `1. Enforce an ownership check server-side on every request that accepts an object identifier — the check must not be inferable from client input.
2. Centralise the check in a shared authorisation layer rather than per-endpoint.
3. Consider opaque identifiers (UUIDs) to remove trivial enumeration, as a secondary measure only.
4. Add authorisation regression tests that assert cross-tenant access returns 403/404.`,
    defaultReferences: [
      { title: 'OWASP Authorization Testing Guide', url: 'https://owasp.org/www-project-web-security-testing-guide/' },
    ],
    defaultCustomFields: { exploitability: 'PROVEN' },
    tags: ['access-control', 'owasp-a01', 'idor'],
  },
  {
    title: 'Stored Cross-Site Scripting in {{parameter}}',
    assessmentType: 'PENTEST',
    cweId: 'CWE-79',
    defaultSeverity: 'HIGH',
    defaultCvssVector: 'CVSS:3.1/AV:N/AC:L/PR:L/UI:R/S:C/C:H/I:H/A:N',
    descriptionTemplate: `Input submitted to \`{{parameter}}\` on \`{{target}}\` is stored and later rendered into HTML without contextual encoding. The payload \`{{payload}}\` executed in the browser of every user who viewed the affected page.

Because the payload persists server-side, no interaction from the attacker is required after submission.`,
    impactTemplate: `An attacker can execute JavaScript in the session of any user viewing the affected page, including administrators. That allows session theft, forced actions as the victim, and modification of what the victim sees. Escalation to full account takeover follows directly if an administrator views the content.`,
    remediationTemplate: `1. Encode output for its rendering context (HTML body, attribute, JavaScript, URL) at the point of rendering.
2. Prefer a framework's automatic escaping and remove direct HTML injection sinks.
3. Deploy a Content-Security-Policy without \`unsafe-inline\` as a second layer.
4. Set \`HttpOnly\` on session cookies so a successful payload cannot read them.`,
    defaultReferences: [
      { title: 'OWASP XSS Prevention Cheat Sheet', url: 'https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html' },
    ],
    defaultCustomFields: { exploitability: 'PROVEN' },
    tags: ['xss', 'owasp-a03', 'client-side'],
  },
  {
    title: 'Broken Access Control on Administrative Function {{target}}',
    assessmentType: 'PENTEST',
    cweId: 'CWE-284',
    defaultSeverity: 'CRITICAL',
    defaultCvssVector: 'CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:H',
    descriptionTemplate: `The administrative endpoint \`{{target}}\` is hidden from the navigation of standard accounts but is not access-controlled server-side. Requesting it directly with a standard user's session returned the administrative interface and accepted state-changing requests.`,
    impactTemplate: `Any authenticated user can perform administrative actions, including privilege modification. This collapses the application's authorisation model entirely.`,
    remediationTemplate: `1. Enforce role checks server-side on every administrative route, defaulting to deny.
2. Remove reliance on UI-level hiding as an access control.
3. Audit the change log for unauthorised administrative actions.`,
    defaultReferences: [
      { title: 'OWASP A01:2021 Broken Access Control', url: 'https://owasp.org/Top10/A01_2021-Broken_Access_Control/' },
    ],
    defaultCustomFields: { exploitability: 'PROVEN' },
    tags: ['access-control', 'owasp-a01', 'privilege-escalation'],
  },
  {
    title: 'Insecure Deserialization of {{parameter}}',
    assessmentType: 'PENTEST',
    cweId: 'CWE-502',
    defaultSeverity: 'CRITICAL',
    defaultCvssVector: 'CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:H/A:H',
    descriptionTemplate: `\`{{target}}\` deserialises attacker-controlled data from \`{{parameter}}\` using a mechanism that reconstructs arbitrary object graphs. A crafted payload triggered code execution during deserialisation.`,
    impactTemplate: `Remote code execution in the application's runtime context, leading to full compromise of the host and any credentials it holds.`,
    remediationTemplate: `1. Replace the serialisation format with a data-only format (JSON) parsed into explicit types.
2. If native serialisation is unavoidable, apply a strict class allowlist.
3. Sign or encrypt serialised blobs that must round-trip through a client.`,
    defaultReferences: [
      { title: 'OWASP Deserialization Cheat Sheet', url: 'https://cheatsheetseries.owasp.org/cheatsheets/Deserialization_Cheat_Sheet.html' },
    ],
    defaultCustomFields: { exploitability: 'PROVEN' },
    tags: ['deserialization', 'rce', 'owasp-a08'],
  },
  {
    title: 'Hardcoded Credential in {{filePath}}',
    assessmentType: 'SECURE_CODE_REVIEW',
    cweId: 'CWE-798',
    defaultSeverity: 'HIGH',
    descriptionTemplate: `\`{{filePath}}\` contains a hardcoded credential committed to version control. The value is present in the repository history, so rotating the file alone does not revoke it.

Anyone with read access to the repository — including via a fork, a CI log, or a cached clone — holds the secret.`,
    impactTemplate: `The credential grants access to {{system}} outside the application's authorisation model, and cannot be attributed to a user. Repository history means the exposure window extends back to the commit that introduced it.`,
    remediationTemplate: `1. Rotate the credential now; assume it is compromised.
2. Load it from the environment or a secret manager at runtime.
3. Purge it from history, understanding that any existing clone retains it.
4. Add secret scanning to pre-commit hooks and CI to prevent recurrence.`,
    defaultReferences: [
      { title: 'CWE-798: Use of Hard-coded Credentials', url: 'https://cwe.mitre.org/data/definitions/798.html' },
    ],
    defaultCustomFields: { language: 'typescript' },
    tags: ['secrets', 'code-review', 'owasp-a07'],
  },
  {
    title: 'Unsanitised Input Reaches {{sink}}',
    assessmentType: 'SECURE_CODE_REVIEW',
    cweId: 'CWE-20',
    defaultSeverity: 'HIGH',
    descriptionTemplate: `Tracing from \`{{source}}\` in \`{{filePath}}\` shows request-controlled data reaching \`{{sink}}\` with no validation or encoding on the path. No sanitiser is applied at any intermediate frame.`,
    impactTemplate: `The sink executes attacker-influenced data, exposing the application to injection in whatever context \`{{sink}}\` evaluates.`,
    remediationTemplate: `1. Validate at the trust boundary where \`{{source}}\` enters, with an allowlist.
2. Use the sink's parameterised or context-encoding API instead of string assembly.
3. Add a static analysis rule for this source/sink pair so a regression fails CI.`,
    defaultReferences: [
      { title: 'CWE-20: Improper Input Validation', url: 'https://cwe.mitre.org/data/definitions/20.html' },
    ],
    defaultCustomFields: {},
    tags: ['taint-analysis', 'code-review'],
  },
  {
    title: 'Unsigned Messages on {{target}} Queue Permit Tampering',
    assessmentType: 'THREAT_MODEL',
    cweId: 'CWE-345',
    defaultSeverity: 'HIGH',
    descriptionTemplate: `Messages published to the \`{{target}}\` queue cross the {{trustBoundary}} trust boundary without integrity protection. Consumers accept any well-formed message, so a producer that reaches the broker can assert arbitrary content.

The queue is reachable from services with a materially lower trust level than the consumers acting on its messages.`,
    impactTemplate: `An attacker able to publish to the queue can drive consumer-side state changes — the STRIDE Tampering case — with no way for the consumer to distinguish a forged message from a legitimate one. Repudiation follows, since messages carry no verifiable origin.`,
    remediationTemplate: `1. Sign messages at the producer and verify at the consumer before acting.
2. Authenticate publishers per-topic rather than granting broker-wide write access.
3. Include a nonce or sequence number so replayed messages are detectable.
4. Record the verified producer identity in the consumer's audit trail.`,
    defaultReferences: [
      { title: 'Microsoft STRIDE Threat Model', url: 'https://learn.microsoft.com/en-us/azure/security/develop/threat-modeling-tool-threats' },
    ],
    defaultCustomFields: {
      stride: ['TAMPERING', 'REPUDIATION'],
      likelihood: 'POSSIBLE',
      impactRating: 'MAJOR',
      mitigationStatus: 'UNMITIGATED',
    },
    tags: ['stride', 'tampering', 'messaging'],
  },
  {
    title: 'Sensitive Data Stored Unencrypted at Rest in {{target}}',
    assessmentType: 'THREAT_MODEL',
    cweId: 'CWE-311',
    defaultSeverity: 'MEDIUM',
    descriptionTemplate: `\`{{target}}\` persists sensitive records without encryption at rest. Any actor with filesystem or snapshot access — including backup operators and platform administrators outside the application's trust boundary — can read them directly.`,
    impactTemplate: `Information disclosure of the stored dataset without touching the application. Backup media and storage snapshots widen the set of people who can read the data well beyond the intended audience.`,
    remediationTemplate: `1. Enable volume or column-level encryption for \`{{target}}\`, with keys managed outside the storage layer.
2. Encrypt backups and snapshots with the same rigour.
3. Restrict and log direct storage access.`,
    defaultReferences: [
      { title: 'CWE-311: Missing Encryption of Sensitive Data', url: 'https://cwe.mitre.org/data/definitions/311.html' },
    ],
    defaultCustomFields: {
      stride: ['INFORMATION_DISCLOSURE'],
      likelihood: 'UNLIKELY',
      impactRating: 'MAJOR',
      mitigationStatus: 'PLANNED',
    },
    tags: ['stride', 'information-disclosure', 'encryption'],
  },
  {
    title: 'Missing Multi-Factor Authentication on {{target}}',
    assessmentType: 'COMPLIANCE',
    cweId: 'CWE-308',
    defaultSeverity: 'HIGH',
    descriptionTemplate: `Access to \`{{target}}\` is granted on a single authentication factor. Administrative accounts are included, and no compensating control restricts where those accounts may authenticate from.`,
    impactTemplate: `A single credential compromise — phishing, reuse, or infostealer — yields full access. This is a control gap against SOC 2 CC6.1 and the equivalent ISO 27001 A.5.17 requirement, and would be raised as an exception in an audit.`,
    remediationTemplate: `1. Require phishing-resistant MFA (WebAuthn or equivalent) for all administrative access to \`{{target}}\`.
2. Extend the requirement to standard users on a defined timeline.
3. Document any exception with a compensating control and an expiry date.
4. Retain evidence of enforcement for the audit period, not just the current configuration.`,
    defaultReferences: [
      { title: 'NIST SP 800-63B Authentication Guidelines', url: 'https://pages.nist.gov/800-63-3/sp800-63b.html' },
    ],
    defaultCustomFields: {
      framework: 'SOC2',
      controlId: 'CC6.1',
      controlTitle: 'Logical access security measures',
      auditStatus: 'NON_COMPLIANT',
    },
    variables: [
      {
        name: 'target',
        label: 'System or console',
        description: 'The system the control gap applies to, as it should read in the report.',
        type: 'TEXT',
        required: true,
      },
    ],
    tags: ['soc2', 'authentication', 'mfa'],
  },
  {
    title: 'Access Reviews Not Performed for {{target}}',
    assessmentType: 'COMPLIANCE',
    defaultSeverity: 'MEDIUM',
    descriptionTemplate: `No evidence was produced of periodic access reviews for \`{{target}}\` during the audit period. The control is documented in policy but no completed review artefacts exist.`,
    impactTemplate: `Without recurring review, entitlements accumulate and leavers retain access. The control is documented but unevidenced, which an auditor treats as not operating.`,
    remediationTemplate: `1. Run a quarterly access review for \`{{target}}\` with a named approver.
2. Retain the completed review — reviewer, date, decisions — as audit evidence.
3. Automate the extract so the review is repeatable rather than a manual exercise.`,
    defaultReferences: [
      { title: 'AICPA SOC 2 Trust Services Criteria', url: 'https://www.aicpa-cima.com/resources/download/2017-trust-services-criteria-with-revised-points-of-focus-2022' },
    ],
    defaultCustomFields: {
      framework: 'SOC2',
      controlId: 'CC6.3',
      controlTitle: 'Access removal and modification',
      auditStatus: 'NON_COMPLIANT',
    },
    tags: ['soc2', 'access-review', 'governance'],
  },
  {
    title: 'Cardholder Data Retained Beyond Authorisation in {{target}}',
    assessmentType: 'COMPLIANCE',
    defaultSeverity: 'CRITICAL',
    descriptionTemplate: `\`{{target}}\` retains the primary account number after authorisation completes. PCI-DSS requirement 3.4 permits storage only where there is a documented business justification, with the PAN rendered unreadable.`,
    impactTemplate: `Retaining readable PAN data expands the cardholder data environment and is a direct PCI-DSS finding. A breach of this store would be a reportable card-data compromise.`,
    remediationTemplate: `1. Stop retaining PAN after authorisation unless there is a documented, approved justification.
2. Where retention is required, render the PAN unreadable (strong one-way hash, truncation, or tokenisation).
3. Purge existing stored PANs and confirm removal from backups.
4. Re-scope the CDE boundary after remediation.`,
    defaultReferences: [
      { title: 'PCI DSS v4.0', url: 'https://www.pcisecuritystandards.org/document_library/' },
    ],
    defaultCustomFields: {
      framework: 'PCI_DSS',
      controlId: '3.4',
      controlTitle: 'PAN rendered unreadable when stored',
      auditStatus: 'NON_COMPLIANT',
    },
    tags: ['pci-dss', 'data-retention', 'cardholder-data'],
  },
];
