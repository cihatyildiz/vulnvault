# Architecture

How the code is put together and why, for someone reading it for the first time. The
README covers running it and the data model; `SECURITY.md` covers the controls;
`CLAUDE.md` is the short operational brief. This document is the walkthrough.

---

## 1. What the application is

A single-user, loopback-only web app that records manual security-assessment findings and
turns them into client reports. One operator, no accounts, no network egress. Everything
runs in Docker: Next.js on 127.0.0.1:3000 and PostgreSQL on 127.0.0.1:5432.

Two facts shape almost every design decision:

1. **The data is client-confidential and hostile.** A finding body is a writeup of an
   exploit and routinely contains live XSS payloads, SQL fragments and attacker-controlled
   URLs pasted from a target. Anything that renders or exports it is handling untrusted
   input, even though the operator typed it.
2. **The report is the deliverable.** Losing a draft or silently changing an issued
   document is worse than any missing feature. Autosave, the layout snapshot and the
   soft-delete-by-default rule all come from this.

## 2. Reading order

If you want to understand the system rather than a single change, read in this order:

| # | File | Why it comes here |
|---|---|---|
| 1 | `db/schema/*.ts` | The domain, stated once. Start with `assessments.ts` and `findings.ts`. |
| 2 | `lib/validation/custom-fields.ts` | The activity/shape taxonomy that the rest of the app bends around. |
| 3 | `lib/severity.ts` | Severity, CVSS and the risk matrix — the only place any of that is decided. |
| 4 | `lib/services/findings.ts` | The archetypal service: validate, guard, derive, write, audit. |
| 5 | `lib/actions/findings.ts` | How a service is exposed to the browser. Thin by rule. |
| 6 | `app/assessments/[id]/page.tsx` | The workspace: the busiest read path in the app. |
| 7 | `components/workspace/finding-editor.tsx` | The busiest write path, and the trickiest state. |
| 8 | `app/reports/[id]/preview/page.tsx` | What a report *is*: a section list rendered to HTML, then to PDF. |

## 3. Layers, and what may import what

```
        app/  (routes: pages, route handlers)
          │  reads via services, writes via actions
          ▼
      lib/actions/  ('use server' — the only browser-callable write surface)
          │  validate → call service → revalidatePath
          ▼
      lib/services/  (all business logic; plain async functions)
          │  take an optional `db` handle
          ▼
      db/  (Drizzle schema + client)
```

Alongside, used by every layer:

- `lib/validation/*` — Zod schemas, shared by services and forms. The single definition of
  what a valid input is.
- `lib/severity.ts`, `lib/findings/attributes.ts`, `lib/format.ts`, `lib/uploads.ts` —
  domain helpers with exactly one owner each.
- `lib/report/*` — the Markdown, DOCX and PDF renderers.
- `components/*` — presentation. Server components by default; `'use client'` only on
  leaf interactive components, never on a `page.tsx`.

**The rules that matter:**

- **A page never contains business logic.** It awaits services and passes plain data down.
- **A service never imports an action, a component, or `next/*`.** That is what lets the
  integration suite call it directly against a real database.
- **A service takes `db` as its last parameter**, defaulting to the shared client. Passing
  a transaction handle is how a caller composes several services atomically.
- **An action is a wrapper.** Validate, call one service, `revalidatePath`, return
  `{ ok }`. If an action grows a branch, the branch belongs in the service.
- **Route Handlers exist only for** file serving, upload intake, exports, backups and
  health. Everything else is a Server Action. The test is whether the response has to be
  a file or the request body has to be multipart.

## 4. How a request actually flows

**Reading a page.** `app/assessments/[id]/page.tsx` is a server component. It awaits
several services in one `Promise.all`, maps rows to plain props, and renders. Every route
is `force-dynamic`; nothing is prerendered, because everything depends on the database and
there is one user.

**Writing from a form.** A client component calls an action from `lib/actions/*`. The
action validates with Zod, calls the service, and calls `revalidatePath` for the route it
affected. Next returns the re-rendered tree with the action's response, so the client does
**not** call `router.refresh()` — see §7.

**Uploading a file.** `POST /api/uploads` (or `/api/branding`) because the body is
multipart. The handler runs the bytes through `lib/uploads.ts`, which sniffs the type from
magic bytes, refuses anything outside the allowlist, strips image metadata by re-encoding,
and generates the stored path. Those routes revalidate nothing, so their client components
*do* refresh the router themselves.

Upload bodies pass through `proxy.ts`, and Next buffers such a body in memory, cutting
it off without an error past `experimental.proxyClientMaxBodySize` (10 MB by
default). `next.config.ts` raises it to clear the 500 MB backup limit, so **a route that
declares a larger limit has to raise it too**. The setting is global, and a restore near
500 MB takes a few GB of memory while it runs.

**Exporting a report.** `GET /api/reports/[id]/export-pdf` loads Chromium against
`/reports/[id]/preview` with JavaScript disabled and every non-loopback request aborted.
The preview page is therefore the source of truth for what a PDF looks like: if you change
the report, change that page.

## 5. The domain concepts worth knowing before you edit

**Activity vs shape.** An *activity* is the discipline (`EXTERNAL_NETWORK`); a *shape* is
the attribute set a finding records (`NETWORK`), stored in `custom_fields.kind`. Several
activities share a shape. `shapeForActivity()` maps one to the other, and comparing a
`kind` to a `type` directly is always a bug.

**Severity has one owner.** `lib/severity.ts` derives severity from a CVSS vector or the
5×5 likelihood/impact matrix, and writes the numeric `severity_rank` used for every sort.
Nothing orders by the Postgres enum, because enum order follows declaration order and
would shift if the enum were extended. A severity that disagrees with the derived one
requires a recorded reason.

**A report is a snapshot.** `reports.sections_config` is copied from the template at
creation, so editing a layout can never restructure a document already sent to a client.
The report builder can edit *that report's* copy; the template page edits the template.

**Deletes are soft, except one.** Everything sets `deleted_at`. The single hard delete is
`purgeAssessment`, which exists so a contractual deletion clause can be honoured, and which
leaves a `purge_log` row as proof. There is no scheduler; purge is always a deliberate act.

**Refs are minted, never reused.** A finding's `ref` (`PT-001`) comes from a counter on the
parent project incremented with `UPDATE … RETURNING`. It is atomic, does not scan the
findings table, and cannot hand out a ref twice even after a delete.

## 6. Where the state lives on the client

Most of the UI is server-rendered. The interactive parts follow one of three patterns:

- **Fire and forget.** A control calls an action and lets revalidation update the screen
  (`status-select.tsx`, `archive-button.tsx`).
- **Optimistic with re-adoption.** Local state renders immediately, and the server's props
  are re-adopted whenever they change and no write is in flight (`report-builder.tsx`,
  `finding-list.tsx`). This is the pattern to copy for anything reorderable.
- **Owned draft.** The finding editor holds the whole draft and autosaves on a debounce.
  It is initialised once per mount, and the parent remounts it with `key={finding.id}`
  rather than syncing props into state.

The editor's autosave has one subtlety worth reading the comment for: a save that lands
while the user is still typing must **not** report "saved", because the state change would
cancel the pending save of the newer keystrokes. `tests/unit/finding-editor.test.tsx`
exists specifically to keep that fixed.

## 7. Conventions that are easy to violate

- **Actions revalidate; clients do not also `router.refresh()`.** The two exceptions are
  evidence upload and logo upload, which go through Route Handlers and so have nothing
  revalidating for them.
- **Every refusal the operator should read extends `UserFacingError`** (`lib/errors.ts`).
  `toActionError` surfaces those verbatim and reports anything else as a generic failure
  with a server-side log. Adding a refusal without extending it makes the message vanish.
- **Enum values become prose through `humanize()`**, and styled native selects are
  `NativeSelect` / `EnumSelect`. `EnumSelect` infers its option type from the field, so an
  option outside the vocabulary is a compile error rather than a cast.
- **A plain object exported from a `'use client'` module does not survive being imported by
  a server component** — you get a client reference and reads yield `undefined`, with no
  error. Shared constants go in `lib/`. This bit the report-layout list once; the comment
  in `lib/report/sections.ts` records it.
- **Comments explain why, not what.** Some files have none because there is nothing
  non-obvious in them: the twelve attribute forms under
  `components/workspace/custom-fields/` are a mechanical field-per-attribute rendering, and
  `components/ui/*` is generated shadcn/ui. Don't add narration to those.

## 8. Recipes

**Add an activity type.** `ASSESSMENT_TYPES` plus a migration for the enum value, then
`SHAPE_BY_ACTIVITY`. If it needs a genuinely new attribute set, also the Zod union,
`emptyCustomFields`, `describeAttributes` and `FIELD_RENDERERS`. All four are exhaustive,
so `tsc` lists the work.

**Add a report section.** The union in `lib/validation/report-config.ts`, then the label
and blank value in `lib/report/sections.ts`, then a case in each of the three renderers:
`app/reports/[id]/preview/page.tsx`, `lib/report/markdown.ts`, `lib/report/docx.ts`. The
preview's `Section` function has an explicit return type so a missing case is a type error.

**Add a field to a table.** Edit `db/schema/*.ts`, run `npm run db:generate`, read the
generated SQL in `drizzle/`, commit it. Never `db:push` — the migration history is the
record. Then update the matching Zod schema; the two are not generated from each other on
purpose, because the API shape and the storage shape are allowed to differ.

**Add a page.** A `page.tsx` with `export const dynamic = 'force-dynamic'`, awaiting
services. Add it to the nav in `app/layout.tsx`, and add a case to the accessibility spec —
`tests/e2e/accessibility.spec.ts` is what keeps the app usable, and a page that is not in
it is not covered.

**Add a mutation.** Service function first, with its Zod schema and its guards. Then a
thin action. Then the UI. Write the integration test against the service, not the action.

## 9. Tests: which layer to use

| Layer | Location | What belongs there |
|---|---|---|
| Unit | `tests/unit/*.test.ts` | Pure logic: severity, CVSS, sanitisation, placeholders, the attribute descriptor, the action-error envelope. No database. |
| Component | `tests/unit/*.test.tsx` | React behaviour with a `// @vitest-environment jsdom` docblock and heavy children mocked. Used where the *interaction* is the risk. |
| Integration | `tests/integration/*.test.ts` | Services against a real Postgres (`vulnvault_test`), which is created and migrated automatically and refuses any database whose name does not end in `_test`. This is where most coverage lives. |
| End-to-end | `tests/e2e/*.spec.ts` | Playwright against the running container. Reserved for things only a browser proves: hydration, the CSP, accessibility, the export round trip. |

Two of the e2e suites are gates rather than examples: `accessibility.spec.ts` fails the
build on any critical or serious axe violation and on any horizontal overflow, and
`security-headers.spec.ts` fails it on any CSP violation the browser reports.

`npm run cvss:conformance` is a separate check that scores every CVSS v3.1 and v4.0 base
vector against the specification formula and the FIRST reference implementation. Run it
after touching `lib/severity.ts` or upgrading the CVSS library.

## 10. Things that will surprise you

These are in `CLAUDE.md` as well, because they each cost real debugging time:

1. Docker reports `COPY . .` as `CACHED` when files have changed, shipping a stale image.
   Always `make rebuild` (which passes `--no-cache`).
2. `@pandatix/js-cvss` is unmaintained and has two defects `lib/severity.ts` works around:
   a throwing `Vector()` and v4.0 rounding that is 0.1 low on 450 vectors.
3. shadcn/ui here is the `base-nova` style on Base UI, not Radix: components take a
   `render` prop, not `asChild`, and `Button` has neither.
4. `next build` type-checks `tests/` and `scripts/` too, so a type error in a test breaks
   the container build.
5. The environment and the database connect on first use, not at import, which is why the
   Dockerfile needs no placeholder `DATABASE_URL`.
