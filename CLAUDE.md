# CLAUDE.md — VulnVault

Local-first manual security assessment tracker and report generator. Single user, no
authentication, loopback only. Holds client-confidential findings.

Read `docs/ARCHITECTURE.md` first if you are new to the code — layers, request flow,
domain concepts, recipes. Then `README.md` for setup and the data model,
`docs/SECURITY.md` for the security controls and why each exists.

---

## Run it

Everything runs in Docker. **The app is expected to be up while you work** — the e2e
suite and the UI audit drive the container, not a dev server.

`make` is the front door and encodes the prerequisites — `make test` starts Postgres,
`make test-e2e` starts the whole stack, and the destructive targets ask first. Run bare
`make` for the target list.

```bash
make setup               # first run: deps, .env.local, browsers, stack, sample data
make up                  # postgres + app, both on 127.0.0.1
make check               # typecheck + lint + tests + e2e
make rebuild             # after ANY source change (see the cache trap below)
```

The npm scripts remain the definition of how each tool is invoked; the Makefile only
orchestrates them. Prefer `make` targets in instructions, and add new tool invocations to
`package.json` rather than inlining them in the Makefile.

CI (`.github/workflows/ci.yml`) runs the same targets — typecheck, lint, test, up, seed,
test-e2e — so green locally means green in CI. Destructive targets prompt unless `CI` is
set. **Never edit the Makefile's `confirm` macro with a JS string replace**: `String.replace`
collapses `$$` to `$`, which silently disabled the prompt once and truncated the database.

| Command | Purpose |
|---|---|
| `npm run docker:rebuild` | **Use this after any source change** (see the cache trap below) |
| `npm run typecheck` | `tsc --noEmit`, strict, `noUncheckedIndexedAccess` |
| `npm run lint` | eslint; `react/no-danger` is an error, not a warning |
| `npm test` | 365 unit + integration against a real Postgres (`vulnvault_test`), plus jsdom component tests |
| `npm run test:e2e` | 34 Playwright specs (3 request guard + 9 smoke + 10 accessibility + 2 CVSS calculator + 5 security headers + 3 report layout + 2 upload limits) against the container |
| `npm run ui:audit` | Screenshots + axe + overflow diagnostics; writes to `./ui-audit` |
| `npm run cvss:conformance` | Scores every CVSS v3.1 and v4.0 Base vector against the spec / FIRST reference; run after touching `lib/severity.ts` or the CVSS library |
| `npm run db:generate` / `db:migrate` | Drizzle migrations (SQL committed in `drizzle/`) |

`npm test` creates and migrates its own database and refuses to run against one whose
name does not end in `_test`. It never touches working data.

---

## Traps that cost real time

**1. Docker Desktop reports `COPY . .` as `CACHED` when files have changed.** This
silently ships a stale image — it caused two phantom e2e failures and hid a real type
error for an entire session. Always use `npm run docker:rebuild` (which passes
`--no-cache`). If a change does not appear in the running app, this is why.

**2. `@pandatix/js-cvss@0.4.4` is unmaintained and has two defects `lib/severity.ts`
works around.** (a) `Vector()` throws `invalid CVSS v3.1 metric 0` on vectors it scores
correctly, so the assessor's input is stored verbatim and never round-tripped; calling
`Vector()` makes every CVSS score silently `null`. (b) Its v4.0 rounding lacks the
floating-point epsilon the official FIRST calculator uses, scoring 450 of the 104,976
Base vectors 0.1 too low; `lib/severity.ts` replaces the library's static `roundup` at
module load. Both v3.1 (against the spec formula) and v4.0 (against the FIRST reference
implementation) were verified exhaustively — `tests/unit/cvss-scoring.test.ts` pins the
cases. Do not "simplify" either workaround, and re-run the sweep if the library is ever
upgraded.

**3. shadcn/ui here is the `base-nova` style, built on Base UI — not Radix.** Components
take a `render` prop, **not** `asChild`. `Button` has neither; style an `<a>` with
`buttonVariants({...})` instead. Components import `cn` from a real `cn` package
(re-exported by `lib/utils.ts`) — that is not a bug.

**4. Vitest needs the JSX override in `vitest.config.mts`.** `tsconfig.json` sets
`jsx: "react-jsx"` for Next 16. Vite 8 transforms with Oxc, so the override is the `oxc:`
block — the older `esbuild:` option is ignored.

**5. `next build` type-checks `tests/` and `scripts/` too.** A type error in a test breaks
the container build. Deliberate — a stricter gate — but surprising the first time.

**6. `String.replace` with a string replacement collapses `$$` to `$`.** Editing the
Makefile (or any file containing shell `$$var`) that way silently corrupted the `confirm`
guard, which then ran a destructive seed without asking — twice. Use a function replacer
(`str.replace(re, () => text)`) or write the whole file.

**7. Server actions update optimistically.** Asserting on local state and then navigating
races the write. In e2e, wrap the navigation in `expect(async () => {...}).toPass()`.
Getting this wrong produced a flaky test.

---

## Architecture invariants

Break these and something important stops being true.

- **`lib/services/*` holds all business logic** as plain async functions taking an
  optional `db` handle. `lib/actions/*` are thin `'use server'` wrappers that validate,
  call a service, and `revalidatePath`. This is what lets the integration suite exercise
  the real logic directly.
- **Actions revalidate; client components do not `router.refresh()` after them.** A
  Server Action that calls `revalidatePath` for the current route already returns the
  fresh tree. The one exception is evidence upload, which goes through a Route Handler
  (multipart) and so refreshes itself in `evidence-panel.tsx`.
- **Every refusal the assessor should read extends `UserFacingError`** (`lib/errors.ts`).
  `toActionError` surfaces those verbatim and reports anything else generically. It used
  to match `error.name` against a string list, so a rename silently downgraded the
  message; `tests/unit/result.test.ts` pins the hierarchy.
- **Environment and database connect on first use, not at import.** `getEnv()` in
  `lib/env.ts` validates lazily and `db/client.ts` exposes `db` as a Proxy that opens the
  pool on the first query. That is why the Dockerfile has no placeholder `DATABASE_URL`
  for `next build`. Scripts and tests close it with `closePool()`.
- **Route Handlers exist only for** file serving, upload intake, exports, and health.
  Everything else is a Server Action.
- **`components/markdown-view.tsx` is the only Markdown renderer.** Finding bodies
  contain live XSS payloads. `rehype-sanitize` runs *before* `rehype-highlight`;
  `dangerouslySetInnerHTML` is banned by lint. Never add `rehype-raw`.
- **`lib/uploads.ts` is the only place a filesystem path is constructed.** Type is sniffed
  from magic bytes; SVG is rejected; EXIF is stripped by re-encoding.
- **The CVSS calculator never scores anything itself.** `components/workspace/cvss-calculator-dialog.tsx`
  builds a vector from plain-language answers and hands it to `scoreCvss` — the same
  function the server uses on save. Questions and metric codes live together in
  `lib/validation/cvss-metrics.ts`; splitting them would let the wording drift from the
  vector it produces. Only Base metrics are modelled.
- **`lib/severity.ts` is the single source of severity truth.** Ordering always uses
  `severity_rank` (numeric), never the Postgres enum — enum order follows declaration
  order and would shift if extended. Severity diverging from CVSS/the risk matrix
  requires a recorded reason.
- **PDF export aborts every non-loopback request** and runs with JavaScript disabled.
  A finding referencing `http://attacker.example/x.png` must never be fetched. The
  Chromium sandbox stays on — the container runs as uid 1000 precisely so it can.
- **`reports.sections_config` is a snapshot** taken at creation. Editing a report template
  must never alter an already-issued report. The builder edits the report's own copy;
  `/report-templates` edits the template. Section labels and blank values live in
  `lib/report/sections.ts`, **not** in the client component — a plain object exported from
  a `'use client'` module reaches a server component as a client reference and reads
  `undefined` with no error, which silently emptied the layout list once.
- **A cover logo is a `branding_assets` row referenced by id**, never a path in
  `headerFooterConfig`. `/api/uploads/[...path]` serves only paths recorded in
  `evidence_attachments`, so a bare path would be unservable or force that check open.
- **Activity ≠ shape.** An *activity* is the discipline (`EXTERNAL_NETWORK`); a *shape* is
  the attribute set (`NETWORK`), stored as `custom_fields.kind`. Several activities share
  one shape. Use `shapeForActivity()`; never compare a `kind` to a `type` directly.
- **`lib/findings/attributes.ts` is the single attribute descriptor.** Markdown, DOCX and
  the HTML preview all consume it. Before it existed the same switch was written three
  times and outputs drifted. Do not re-inline it.
- **Archived projects are read-only, enforced server-side** in `createFinding`,
  `updateFinding` and `setActivities` — not just hidden in the UI. Their reports stay
  fully exportable; that is the deliverable.
- **The CSP lives in `proxy.ts`, not `next.config.ts`,** because it carries a
  per-request nonce. `script-src` must never gain `'unsafe-inline'`; Next picks the nonce
  up from the request header. `tests/e2e/security-headers.spec.ts` fails the build on any
  browser-reported violation, so a policy change that breaks a page is caught.
- **`lib/request-guard.ts` stands in for authentication against the browser.** Middleware
  refuses a non-loopback `Host` and cross-origin writes or `/api/` calls. A new route must
  stay inside the proxy matcher.
- **A backup bundle is untrusted input.** `lib/backup/*` schema-validates the JSON and
  re-ingests every evidence file through `lib/uploads.ts` rather than trusting the recorded
  mime type or path. Restore is additive and never overwrites an existing project. Don't
  add an "overwrite" mode; don't export `audit_log` or `purge_log`.
- **Search goes through the tsvector columns**, never `ILIKE` over Markdown bodies
  (`lib/services/search.ts`). Snippets come from `ts_headline` with control-character
  markers and are rendered as text nodes via `components/search/snippet.tsx` — a finding
  body is never treated as markup, so highlighting must not become HTML.
- **`purgeAssessment` is the only hard delete.** Everything else soft-deletes. It removes
  the project, findings, evidence rows and files, reports and their audit entries, refuses
  unless the project is archived or deleted and the title and a reason are supplied, and
  leaves a `purge_log` row as the proof of deletion. Nothing purges automatically —
  `retention_until` only makes the obligation visible. Don't add a scheduler.

### Adding an activity type

Compiler-enforced in three places: `ASSESSMENT_TYPES` (+ a migration for the enum value),
`SHAPE_BY_ACTIVITY`, and — only if it needs a genuinely new attribute set — the Zod union,
`emptyCustomFields`, `describeAttributes`, and `FIELD_RENDERERS` in
`components/workspace/custom-fields/index.tsx` (one file per shape alongside it). Reusing
an existing shape costs two lines. Enum dropdowns in those forms use `EnumSelect`
(`components/ui/native-select.tsx`), which infers the option type from the field — an
option outside the Zod vocabulary is a compile error, not a cast.

---

## Testing posture

- Unit tests cover pure logic (severity, CVSS, sanitisation, placeholders, the attribute
  descriptor, the action-error envelope).
- Component tests are `tests/unit/*.test.tsx` with a `// @vitest-environment jsdom`
  docblock and `vi.mock` for heavy children. `finding-editor.test.tsx` pins the autosave
  revision guard — the one bug in this codebase that lost user data.
- Integration tests hit a real Postgres and exercise services directly. Imports go at the
  top of the file; no `await import()` inside test bodies.
- `tests/e2e/accessibility.spec.ts` **fails the build on any critical or serious axe
  violation, or any horizontal overflow.** It got to zero from 88 violations; keep it there.
- `npm run ui:audit` is for judgement calls, not gating — it writes screenshots you can
  actually look at, and names the elements causing overflow.

---

## Current state

Working and verified: multi-discipline projects, the finding workspace with autosave and a
guided CVSS calculator, knowledge base with template variables (both directions),
evidence upload, the report builder, PDF/DOCX/Markdown export, the project lifecycle,
archiving, client contacts (editable, `/assessments/:id`), retention dates with purge
(`/retention`), global search (`/search`), backup and restore (`/settings`), finding
restore, manual finding order, finding re-typing, report layouts with a cover logo
(`/report-templates`), and a nonce-based CSP.

Measured: 365 unit/integration passing, 34 e2e specs; 0 axe violations across 14 page states;
nothing above 6 ms at 20k findings (`scripts/scalability-check.ts`).

### Known gaps

| Gap | Note |
|---|---|
| Workspace pagination | The finding list loads up to 300 rows; no paging control |
| New report section kinds | Reorder, retitle and custom prose are supported; a new *kind* still needs code in three renderers |
| `npm audit` | MODERATE in `esbuild`, under `drizzle-kit`; dev-server only. |
| CVSS library | `@pandatix/js-cvss` is unmaintained with two patched defects (trap 2). Vendoring the FIRST reference for v4.0 is the long-term fix. |


---

## Conventions

- Comments explain *why*, not *what*. No section-divider banners in components.
- `'use client'` only on leaf interactive components, never a `page.tsx`.
- Server actions return `{ ok, data }` / `{ ok, error }` — never throw to the client.
  Expected refusals (archived, out-of-scope, missing variables) extend `UserFacingError`
  and surface verbatim via `toActionError`.
- Enum values become prose through `humanize()` in `lib/format.ts`; styled native
  `<select>`s are `NativeSelect` / `EnumSelect`. Don't re-inline either.
- Exact dependency versions, no `^`. `.npmrc` pins public npm.
- `env.example` has no leading dot deliberately — some sandboxes deny writes to
  `.env*`. Copy it to `.env.local`.
