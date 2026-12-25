# Security controls

VulnVault stores, renders and exports content that is hostile by construction. A finding
body legitimately contains `<img src=x onerror=…>`, `'; DROP TABLE`, SVG polyglots and
URLs pointing at attacker-controlled hosts, because those are the artifacts of the work.
The controls below exist because of that, not as generic hardening.

Threat model in one line: **the data is the attack**, the operator is trusted, and the
app is single-user on loopback.

Each control names the test that proves it. `npm test` runs them all.

---

## 1. Rendered Markdown is inert

`components/markdown-view.tsx` is the only Markdown renderer in the codebase. It runs
`react-markdown` with `rehype-sanitize` against an explicit allowlist
(`lib/markdown.ts`), and `rehype-highlight` **after** sanitisation — highlighting only
emits its own `<span class="hljs-*">`, so running it downstream of the filter cannot
reintroduce anything, whereas running it first would force the allowlist to be widened.

`rehype-raw` appears nowhere, so raw HTML in Markdown is never parsed. The sanitiser is
the second layer, and it also covers Markdown's own injection surface: link and image
URLs. `defaultSchema` restricts `href`/`src` to http, https, mailto and tel, which is
what blocks `javascript:` and `data:`.

`dangerouslySetInnerHTML` is banned by ESLint (`react/no-danger: error`) so this is
enforced by `npm run lint`, not by convention.

*Proven by:* `tests/unit/markdown-sanitize.test.ts` — 20 cases covering `<script>`,
`onerror`, `javascript:` (including case-variant and whitespace-padded), `data:text/html`,
inline SVG, `<iframe>`, `<style>`, `<form>`/`<input>`, plus positive cases confirming
tables, fenced code and highlighting still render. Also `tests/e2e/smoke.spec.ts` pastes
a payload through the real editor and asserts no dialog fires and no global is set.

## 2. Uploads are typed by magic bytes, never by the client

`lib/uploads.ts` allowlists `image/png`, `image/jpeg`, `image/webp`, `application/pdf`
and `text/plain`, determined with `file-type` from the file's magic bytes. The
`Content-Type` header and the filename extension are treated as untrusted display data.

**SVG is rejected.** It is a script container. Because `file-type` identifies by magic
bytes it cannot recognise SVG — it is text — an early implementation classified `.svg`
as `text/plain` and stored it. `looksLikeMarkup()` closes that: a text payload whose
first non-whitespace byte is `<`, or which contains an `<svg`/`<html`/`<script`/`<?xml`
marker, is refused.

A file whose magic bytes claim PNG but which cannot be decoded is refused rather than
stored, so polyglots do not survive ingest. Limit is 15 MB, checked before and after
`formData()` parsing.

*Proven by:* `tests/integration/uploads.test.ts` — SVG, HTML-as-`.txt`, XML, a Mach-O
binary renamed `.png`, a ZIP renamed `.pdf`, binary garbage, an undecodable PNG, an empty
file and an oversized file are all rejected; a genuine text artifact is still accepted.

## 3. Image metadata is stripped

Raster uploads are re-encoded through `sharp`, which drops every metadata block. EXIF from
a screenshot taken on a client site can carry GPS coordinates and device identifiers into
a deliverable; that is an incident, not a hypothetical. `.rotate()` bakes in EXIF
orientation first so the stripped image is not displayed sideways.

*Proven by:* `tests/integration/uploads.test.ts` writes a JPEG with EXIF `Copyright` and
`Artist` tags, stores it, and asserts the written file has no `exif` block and that
neither string survives anywhere in the bytes.

## 4. Stored paths are server-generated and contained

Filenames are `<yyyy>/<mm>/<uuid>.<ext-from-sniffed-type>`. The client's filename is kept
for display only and is never used to build a path.

`resolveStoredPath()` in `lib/uploads.ts` is the only place a stored path becomes a
filesystem path. It rejects null bytes, then asserts the resolved path is inside the
uploads root using `root + path.sep` — the separator matters, or a sibling directory
sharing a string prefix (`data/uploads-evil`) would pass a naive `startsWith`.

Serving applies a **second, independent** control: `GET /api/uploads/[...path]` looks the
path up in `evidence_attachments` and 404s if there is no row. Even if containment were
bypassed, only files this application deliberately recorded are readable.

*Proven by:* `tests/integration/uploads.test.ts` (six traversal shapes, null byte,
prefix-sharing sibling) and `tests/integration/api-routes.test.ts` (traversal through the
route returns 400/404 with no file content; a real file whose row was deleted becomes
unreadable). `tests/e2e/smoke.spec.ts` repeats the traversal against the container.

## 5. Served artifacts cannot be coerced into executing

`GET /api/uploads/[...path]` sends:

- `Content-Type` from the **stored, sniffed** mime — never from the request;
- `Content-Disposition: inline` only for png/jpeg/webp, `attachment` for everything else;
- `X-Content-Type-Options: nosniff`;
- `Content-Security-Policy: default-src 'none'; sandbox; style-src 'none'`;
- `Cross-Origin-Resource-Policy: same-origin`.

`text/html` and `image/svg+xml` are never served, because they are never stored.

*Proven by:* `tests/integration/api-routes.test.ts` asserts each header, and that a
`text/plain` artifact is forced to download.

## 6. PDF export does not phone home

`lib/report/pdf.ts` runs Puppeteer with request interception and **aborts any request
whose hostname is not `127.0.0.1`, `localhost` or `::1`**, recording what it blocked.

Without this, a finding referencing `http://attacker.example/beacon.png` — a perfectly
normal thing to paste while documenting an exploit — would be fetched from the assessor's
machine on every export. That is an outbound beacon confirming the report was opened, and
an SSRF from whatever network position the host holds.

The renderer also runs with **JavaScript disabled**. The preview is fully server-rendered
(risk charts are inline SVG precisely so no client code is needed), so nothing is lost.

The Chromium **sandbox stays enabled**: `--no-sandbox` is not passed. Chromium refuses to
enable its sandbox as root, so the container runs as the unprivileged `node` user and
compose grants `SYS_ADMIN` for the user namespaces the sandbox needs. Dropping the
sandbox instead would remove a real boundary around the code that parses attacker-supplied
markup.

The blocked count is returned as `X-VulnVault-Blocked-Requests` and logged server-side, so
an assessor can see that a finding referenced an external resource which was not fetched.

*Verified:* a finding containing `![poc](http://attacker.example/beacon.png)` exported
successfully with `x-vulnvault-blocked-requests: 1` and a 10-page PDF.
`tests/e2e/smoke.spec.ts` asserts the header is `0` for clean content.

## 7. URLs in references are scheme-restricted

`lib/validation/common.ts` parses every reference URL and accepts only `http:` and
`https:` — a `javascript:` reference would be a live sink even after HTML sanitisation.
Rendered links carry `rel="noopener noreferrer nofollow"` and `target="_blank"`, so an
attacker-controlled host gets no referrer and no link equity.

*Proven by:* `tests/unit/markdown-sanitize.test.ts` (the `rel` assertion) and the Zod
schema's own tests via the finding suite.

## 8. Exports are escaped for their destination

`markdownTableCell()` in `lib/markdown.ts` escapes every value interpolated into
generated Markdown — finding titles, asset names, control IDs, captions — neutralising
`|` and newlines (which break a table row), `{{…}}` (a live macro in Confluence and Jira
on paste) and `[…]` (a link reference). Finding **bodies** are emitted verbatim, because they are Markdown the assessor
wrote deliberately and escaping them would destroy intentional formatting.

Code snippets are always emitted inside a fenced block with an explicit language, so the
destination wiki cannot interpret them as markup.

*Proven by:* `tests/unit/markdown-sanitize.test.ts` (escaping helpers) and
`tests/integration/reports.test.ts` (a finding titled `Broken | table | title` does not
break the metadata table; snippets are fenced with their language).

## 9. Severity cannot be quietly downgraded

Not a confidentiality control — an integrity one, and the reason `audit_log` exists.

`lib/severity.ts` derives severity from the CVSS vector, or from the 5×5 likelihood ×
impact matrix for threat-model findings. If the assessor's chosen severity diverges from
the derived value, a reason is **required** and `severity_overridden` is set; the reason
is printed in the report. Every severity and status change is written to `audit_log`
inside the same transaction as the mutation.

Markdown body edits are deliberately *not* audited — autosave fires constantly and would
bury the decisions that matter.

*Proven by:* `tests/unit/severity.test.ts` and `tests/integration/findings.test.ts`
(divergence without a reason is refused; the audit row records old and new values;
description edits produce no audit row).

## 10. Environment and network posture

- `lib/env.ts` validates configuration at import and **refuses a non-loopback
  `APP_BASE_URL`**, so PDF export cannot be pointed at a remote origin.
- Compose publishes both services on `127.0.0.1` only. The app binds `0.0.0.0` *inside*
  the container because Docker port publishing requires it; the loopback guarantee comes
  from the host-side mapping.
- No authentication exists. This is a deliberate single-user design, and the reason the
  network posture is the boundary.
- No outbound network calls at runtime: no CDN fonts (`next/font/google` was removed in
  favour of a system stack so the build is offline-capable), no telemetry
  (`NEXT_TELEMETRY_DISABLED=1`), no analytics.
- The container runs as uid 1000 (`node`), not root.

## 11. Data at rest

`data/` and `.env*` are gitignored; `env.example` holds no real values. Postgres data
lives in a Docker volume that is **not** encrypted at the volume level — full-disk
encryption is the assumed control and is called out in the README.

Evidence files are written `0600`. Deleting evidence removes the row and unlinks the file,
because keeping orphaned client screenshots on disk is a liability rather than a
convenience.

## 12. Retention and purge

Client contracts routinely require engagement data to be deleted after a period. The
application makes that obligation visible and then honours it deliberately, never
automatically.

- **Every project carries a `retention_until` date and a note** naming the clause it comes
  from. Cards, the project page and the Retention page flag projects that are overdue or
  due within 30 days. Nothing deletes itself: an unattended job destroying client data on
  a laptop that was closed for a month is the wrong failure mode.
- **Purge is the only hard delete** (`lib/services/retention.ts`). It removes the project,
  its findings (including soft-deleted ones), evidence rows *and files*, reports, and the
  audit entries about all of them — the trail holds titles, owners and retest notes, which
  are the client's data too. Rows go first in one transaction; files are unlinked after
  the commit, so a failed unlink can never leave rows pointing at data that should be gone.
- **Purge is refused** for a project that is neither archived nor deleted, when the typed
  title does not match, or without a stated reason. The dialog's checks are convenience;
  the service enforces all three.
- **A purge record is kept** (`purge_log`): title, client, counts, reason, actor, time,
  and how many files were removed or already missing. It is the answer to "when and why
  was our data deleted" and is the only trace of a purged project.
- **Soft-deleted projects are listed on the Retention page** because hidden from the
  dashboard is not deleted. Knowledge-base templates created from a project's findings are
  the assessor's own material and are kept, but are listed before the purge is confirmed.

## 13. Response headers, including a verified CSP

Set in `proxy.ts`, not `next.config.ts`, because the policy carries a per-request
nonce that a static header cannot.

`script-src` is `'self' 'nonce-…' 'strict-dynamic'` with **no `unsafe-inline` and no
`unsafe-eval`** in production. Next inlines its bootstrap and streaming-payload scripts,
so the alternative would have been `unsafe-inline` — the one thing a CSP exists to
prevent. Next reads the nonce back from the request header and stamps it onto what it
emits. Nonces force dynamic rendering, which costs nothing here because every route is
already `force-dynamic`.

`style-src` keeps `unsafe-inline` deliberately: Next injects inline `<style>`, and the
report preview and risk matrix use inline `style` attributes so the printed PDF is
self-contained. Inline style is not a script-execution sink. `connect-src 'self'` is the
enforcement of the no-outbound-calls guarantee; `object-src`, `base-uri`, `frame-src` and
`frame-ancestors` are `'none'`. Alongside it: `nosniff`, `X-Frame-Options: DENY`,
`Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy: same-origin`, a minimal
`Permissions-Policy`, and `poweredByHeader: false`.

This was deferred for a long time on the grounds that an unverified CSP is worse than a
documented gap. It is verified now: `tests/e2e/security-headers.spec.ts` loads every page
state with a violation listener attached and fails on any report, checks the policy still
forbids `unsafe-inline`/`unsafe-eval` and that the nonce differs per response, and proves
enforcement by injecting markup — an inline event handler and a third-party script tag —
and asserting neither runs.

One subtlety recorded so it is not mistaken for a hole: under `strict-dynamic`, a script
created with `createElement` and appended by already-running JavaScript **is** allowed.
That is the trade `strict-dynamic` makes. The threat here is parser-inserted markup from a
finding body, which is what the probes cover.

## 14. A backup bundle is untrusted input

`/settings` exports a zip of rows plus evidence files, and restores one. A bundle may have
been edited or produced by another version, so restore treats it exactly like a form
submission:

- `bundle.json` is parsed against a Zod schema; the envelope's `kind` and `schemaVersion`
  are checked first so a version mismatch explains itself.
- **Evidence bytes are re-ingested through `lib/uploads.ts`** — re-sniffed from magic
  bytes, refused if outside the allowlist, image metadata stripped, and the stored path
  generated server-side. A bundle edited to smuggle an SVG in place of a PNG is rejected
  even though the JSON claimed `image/png`; the test asserts this.
- Stored paths, mime types and sizes from the archive are never trusted. A recorded
  checksum that does not match the bytes is reported as a warning.
- Restore is **additive**: it always creates new projects, so an import cannot overwrite
  live findings. Colliding titles are suffixed.
- Zip entry names are generated (`uploads/00000.png`), never taken from the database, so a
  naive extractor elsewhere cannot be walked out of its directory.
- `audit_log` and `purge_log` are deliberately **not** exported: one would assert a change
  history that did not happen on the importing install, the other is proof of a deletion
  performed elsewhere.
- Export is recorded in the audit trail, and the download is sent `no-store`.

## 15. Cover logos reuse the evidence pipeline

A logo is ingested through `storeUpload` like any other artifact — sniffed from magic
bytes, refused unless it is a PNG, JPEG or WebP, re-encoded so embedded metadata is
dropped, and written under a server-generated path. It is recorded in `branding_assets`
and referenced from `headerFooterConfig` **by id**, never by path, and served by
`/api/branding/[id]` with the stored mime type, `nosniff` and a sandbox CSP.

Why a table rather than a path string: `/api/uploads/[...path]` serves only paths recorded
in `evidence_attachments` (control 4), so a bare path in a JSON column would either be
unservable or force that check to be relaxed. A missing logo degrades to no logo — the
DOCX renderer swallows the failure, because losing the deliverable over a decoration is
the wrong trade.

## 16. Other websites cannot reach the app through the browser

Binding to loopback keeps the network out, but not the assessor's own browser, which will
send requests to `127.0.0.1` on behalf of any page it has open. `lib/request-guard.ts`,
run by `proxy.ts`, answers 403 to:

- **A `Host` other than `127.0.0.1`, `localhost` or `[::1]`** (any port). This is the DNS
  rebinding defence: an attacker's domain re-pointed at loopback would otherwise be
  same-origin with the app and could read everything, the backup export included.
- **A cross-origin write, or any cross-origin `/api/` request.** Judged by
  `Sec-Fetch-Site`, falling back to `Origin`. A multipart form post needs no preflight, so
  without this another site could upload or restore data. Another port on the same machine
  counts as foreign.

Following a link to a page from elsewhere still works. Clients that send neither header
(curl, the healthcheck) are allowed: the threat is a browser, and anything else running
locally can already send whatever headers it likes.

There is no setting to add hostnames, on purpose: reaching the app under another name
means exposing an unauthenticated tool.

*Proven by:* `tests/unit/request-guard.test.ts`, and
`tests/e2e/request-guard.spec.ts` against the container.

---

## Deliberately not done

- **Rate limiting, CSRF tokens, session management.** No authentication, so there is no
  session to ride. Cross-origin requests are refused outright (control 16), which needs no
  token.
- **Antivirus scanning of uploads.** Out of scope for a local tool; type allowlisting and
  never executing stored content is the control.

## Residual risks

1. **`SYS_ADMIN` on the app container** is a broad capability, granted so the Chromium
   sandbox can create user namespaces. The alternative (`--no-sandbox`) was judged worse.
   A tuned seccomp profile would be the stricter option.
2. **`npm audit` reports advisories in build-time dependencies** — see the note in the
   README's version table and in `npm audit` output. `postcss` (HIGH) and `esbuild`
   (MODERATE, via `drizzle-kit`) are reachable only at build time or via the dev server,
   not from the running app. Clearing the `postcss` advisory requires Next 16.
3. **Markdown-to-DOCX is lossy** by design; a reader comparing the PDF and the DOCX will
   see different inline formatting.
4. **No integrity protection on the database itself.** An operator with disk access can
   edit findings directly; `audit_log` records application-level changes only.
5. **A backup zip is a full copy of client data in one portable file.** Nothing in the
   application can protect it once written; it is as confidential as a delivered report
   and belongs on the same encrypted disk.
6. **`style-src 'unsafe-inline'`** remains, for the reason given in §13. A stored-XSS
   payload could therefore restyle the page even though it cannot execute script.
