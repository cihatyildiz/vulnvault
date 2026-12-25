# Development and reference

See also [ARCHITECTURE.md](ARCHITECTURE.md) and [CONTRIBUTING.md](../CONTRIBUTING.md).

## Containers and commands

Requires Docker with Compose v2. `make` is the front door — run it with no arguments for
the full target list.

```bash
make setup     # deps, .env.local, Playwright browsers, stack up, sample data
open http://127.0.0.1:3000
```

Day to day:

| Command | Does |
|---|---|
| `make up` / `make down` | Start / stop the stack |
| `make rebuild` | Rebuild the image and recreate the app container |
| `make check` | Every gate: typecheck, lint, tests, e2e |
| `make seed` | Reload sample data (asks first — it truncates) |
| `make example` | Add the Acme showcase project |
| `make logs` / `make shell` | Follow logs / shell into the container |

CI runs the same targets on every push (`.github/workflows/ci.yml`). Node is pinned by
`.nvmrc` (22); `nvm use` picks it up.

Make adds what the npm scripts cannot: `make test` starts Postgres first, `make test-e2e`
starts the whole stack first, `.env.local` is created from `env.example` on demand, and
the destructive targets (`seed`, `db-reset`, `nuke`) ask before running. The underlying
npm scripts still exist and are unchanged.

```bash
# equivalent without make
docker compose up -d --wait
npm run docker:seed             # destructive: truncates first
npm run docker:example
```

`docker:seed` is destructive (it truncates first). `docker:example` is additive and can be
re-run; it builds "Acme Payments Platform — Full Security Review": a five-activity scope,
ten findings across all five types, project variables, a knowledge-base import that
resolves them, three generated evidence screenshots, a retest marked FIXED, a false
positive excluded from the report, and a v1.0 FINAL report that exports to a 17-page PDF.

`docker compose up` starts two containers:

| Service    | What it is                        | Published on         |
| ---------- | --------------------------------- | -------------------- |
| `app`      | Next.js app + Chromium for PDF    | `127.0.0.1:3000`     |
| `postgres` | PostgreSQL 17                     | `127.0.0.1:55432`    |

Both ports are pinned to `127.0.0.1`, so nothing is reachable from the network. Pending
migrations are applied by the app container's entrypoint on every start.

```bash
npm run docker:logs        # follow app logs
npm run docker:shell       # shell inside the app container
npm run docker:down        # stop (data survives)
npm run docker:rebuild     # rebuild without cache + recreate — see the note below
docker compose down -v     # stop and destroy the database volume
```

> **Rebuilds:** use `npm run docker:rebuild` after changing source. On Docker Desktop the
> `COPY . .` layer has been observed reporting `CACHED` even when files changed, which
> silently ships a stale image; `--no-cache` avoids that. If a change does not appear in
> the app, this is why.

## Host development (optional)

Runs the app on the host against the containerised database — faster HMR.

```bash
cp env.example .env.local
npm install
npm run db:up          # Postgres only
npm run db:migrate
npm run db:seed
npm run dev            # http://127.0.0.1:3000
```

`env.example` is named without a leading dot deliberately; copy it to `.env.local`, which
is gitignored.

## Checks

```bash
make check          # all of the below, ordered so the fastest gate fails first
make typecheck      # tsc --noEmit, strict
make lint           # eslint (includes the react/no-danger guard)
make test           # unit + integration tests against a real Postgres
make test-e2e       # Playwright specs against the running container
make audit          # UI screenshots + axe + overflow diagnostics
make bench          # 20k findings, prints the query plan for every hot path
```

`npm test` creates and migrates a separate `vulnvault_test` database, so it never touches
your working data. It refuses to run against a database whose name does not end in
`_test`.

Scalability probe (loads 20k synthetic findings into the test database and prints the
query plan for every hot path):

```bash
npx tsx --env-file-if-exists=.env.local scripts/scalability-check.ts
```

---

## Data model

| Table                     | Purpose                                                              |
| ------------------------- | -------------------------------------------------------------------- |
| `assessments`             | A project: primary activity, lifecycle `status`, `archived_at`, and `client_contacts` (printed on the report). |
| `assessment_activities`   | The selected scope — one row per activity. Findings are limited to these. |
| `assessment_scope_items`  | Structured in/out-of-scope assets, used by the report's scope table. |
| `assessment_variables`    | Project-level `{{variable}}` values that auto-fill template imports. |
| `findings`                | `ref` (`PT-001`), severity + `severity_rank`, CVSS, CWE, retest, Markdown bodies, JSONB `custom_fields`. |
| `finding_assets`          | Which in-scope assets a finding affects.                             |
| `evidence_attachments`    | Screenshots/PoCs: sniffed mime, size, SHA-256, caption.              |
| `vulnerability_templates` | Knowledge base, with declared `variables`.                           |
| `report_templates`        | Reusable section layout.                                             |
| `reports`                 | A report instance. Snapshots the section layout at creation.         |
| `report_findings`         | Inclusion + ordering per report.                                     |
| `audit_log`            | Append-only trail of severity/status changes and exports.            |
| `purge_log`               | Proof that a project was purged: title, client, counts, reason, actor, time. |

Three design points worth knowing:

- **`severity_rank`** is a numeric column derived from `severity`. All ordering uses it;
  nothing orders by the enum, because Postgres enum ordering follows declaration order
  and would change silently if the enum were extended.
- **`reports.sections_config` is a snapshot.** Editing a report template never alters a
  report that has already been issued.
- **`findings.type` is denormalised** from the parent project so `custom_fields` can be
  validated without a join, and so a mixed-scope project can hold findings of several
  shapes.

## How the pieces fit

```
app/                       routes (all force-dynamic; no prerendering)
  api/                     uploads, evidence, exports, health
  assessments/[id]/        finding workspace + report builder
  reports/[id]/preview/    print view — the PDF is rendered from this
components/
  markdown-view.tsx        the ONLY Markdown renderer; sanitised
  workspace/               editor, custom-field renderers, dialogs
  report/                  builder, inline-SVG risk charts
lib/
  services/                all business logic, plain functions taking a db handle
  actions/                 thin 'use server' wrappers (validate → service → revalidate)
  validation/              Zod schemas shared by server and forms
  severity.ts              the single source of severity/CVSS/risk-matrix truth
  uploads.ts               the only place a filesystem path is constructed
  report/                  markdown, docx and pdf renderers
db/schema/                 Drizzle tables; drizzle/ holds committed SQL migrations
```

Mutations go through Server Actions; Route Handlers exist only for file serving, upload
intake and the three export endpoints. Business logic lives in `lib/services/*` as plain
async functions that accept a database handle, which is what makes the integration suite
able to exercise it directly.

## Activities and attribute shapes

Two separate concepts, which is what keeps the taxonomy cheap to extend:

- **Activity** — the discipline (`EXTERNAL_NETWORK`, `SOCIAL_ENGINEERING`, …). A project
  selects a set of them; a finding carries one.
- **Shape** — the attribute set the finding records (`NETWORK`, `SOCIAL`, …), stored as
  `custom_fields.kind`. Several activities share a shape: external and internal network
  testing produce the same kind of finding, while a phishing finding records campaign
  delivery rates and has no host or parameter at all.

`shapeForActivity()` maps one to the other.

**To add a discipline that reuses an existing shape:** add it to `ASSESSMENT_TYPES`
(plus a migration) and map it in `SHAPE_BY_ACTIVITY`. Nothing else — the compiler will
tell you if you miss the map, the category or the ref prefix.

**To add a genuinely new shape:** also extend the Zod union, `emptyCustomFields`,
`describeAttributes` in `lib/findings/attributes.ts`, and `FIELD_RENDERERS`. All four are
`satisfies Record<…>` or exhaustive switches, so `tsc` enumerates the work.

Report rendering goes through **one** descriptor (`lib/findings/attributes.ts`). The
Markdown, DOCX and HTML renderers consume it, so a new shape cannot appear in one output
format and silently vanish from another.

## Knowledge base and variables

A template's bodies contain `{{token}}` placeholders. On import, values resolve in this
order:

1. what you type in the import dialog,
2. the project's variables (`assessment_variables`),
3. the template's own default.

A required variable with no value anywhere fails the import rather than substituting an
empty string. Whitespace is preserved in values — `' OR 1=1 -- ` needs its trailing space
to be a valid MySQL comment.

**Save as template** works in reverse: pick literals in an existing finding
(`https://shop.example`, `q`) and map them to variable names. Substitution is
longest-literal-first, so parameterising both a host and a URL under it does not leave a
fragment behind. Only the Markdown bodies and title are parameterised — `custom_fields`
are copied as defaults, not rewritten.

## Exports

| Format   | Endpoint                            | Notes |
| -------- | ----------------------------------- | ----- |
| Preview  | `/reports/:id/preview`              | Print-optimised HTML, server-rendered, no client JS. |
| PDF      | `/api/reports/:id/export-pdf`       | Puppeteer over the preview. Page numbers come from Chromium's header/footer templates — CSS `@page` counters are not evaluated by print-to-PDF. The cover is rendered separately and prepended, so it is unnumbered. |
| DOCX     | `/api/reports/:id/export-docx`      | Most clients want Word. Markdown is flattened to paragraphs, bullets and fenced code; inline emphasis is not carried over. |
| Markdown | `/api/reports/:id/export-md`        | Single file for Jira/Confluence. Finding bodies are verbatim; interpolated values are escaped. |

## Versions

Installed and pinned exactly (no `^`), resolved from public npm:

| | |
|---|---|
| Next.js | 15.5.25 |
| React | 19.2.8 |
| TypeScript | 5.9.3 (strict, `noUncheckedIndexedAccess`) |
| Tailwind CSS | 4.3.3 |
| shadcn/ui | `base-nova` style (Base UI primitives — components take `render`, not `asChild`) |
| Drizzle ORM / kit | 0.45.2 / 0.31.10 |
| Zod | 4.5.4 |
| PostgreSQL | 17 (alpine) |
| Puppeteer | 25.10.0 (system Chromium in the container) |
| Vitest / Playwright | 5.0.0 / 1.63.0 |

`.npmrc` pins the registry to public npm.

## Data locations and confidentiality

- **Findings** — the `vulnvault-pgdata` Docker volume.
- **Evidence** — `./data/uploads`, bind-mounted into the container. Gitignored.

Both hold client-confidential material. Postgres is **not** encrypted at the volume
level; put this project on an encrypted disk. `docker compose down -v` destroys the
database permanently.

**Retention.** Each project can carry a contractual deletion date (set on the project
page). The **Retention** page lists every stored project — including ones deleted from the
dashboard, which are hidden but not gone — flags overdue dates, and offers **purge**: the
only hard delete, removing findings, evidence files, reports and their audit trail, and
leaving a purge record as proof. Purge requires the project to be archived or deleted,
the title typed back, and a reason. Nothing is deleted automatically.

Security controls are documented in [docs/SECURITY.md](SECURITY.md).

**Reading the code?** [docs/ARCHITECTURE.md](ARCHITECTURE.md) is the walkthrough: the
layers and what may import what, how a request actually flows, the domain concepts to know
before editing, recipes for common changes, and which test layer to reach for.

## Backup and restore

`/settings` exports a zip of one project or the whole install — rows plus evidence files —
and restores one. Restore is **additive**: it creates new projects and never overwrites
what is already there, so importing the same bundle twice gives two copies. A bundle is
treated as untrusted input: the JSON is schema-validated and every evidence file is
re-sniffed and re-written through the upload pipeline. The change history and purge records
stay behind, because copying them would assert events that did not happen on the importing
install.

A backup holds client-confidential material in one portable file. Treat it exactly like a
delivered report.

## Report layouts

`/report-templates` edits which sections a new report starts with, in what order, plus the
page furniture and the cover logo. A report **snapshots** its layout at creation, so
editing a template never restructures a document already sent to a client; the report
builder edits that report's own copy.

A cover logo is uploaded through the same pipeline as evidence — sniffed from magic bytes,
re-encoded to strip metadata, stored under a server-generated path — and referenced by id,
never by path. It prints on the PDF and the DOCX.

## Known gaps

- No pagination in the workspace finding list; it loads up to 300 at a time.
- Report section *content* is fixed per section kind. Reordering, retitling and custom
  prose are supported; a genuinely new section kind needs code in three renderers.
- `npm audit` reports build-time advisories — see the version notes below.
- `next build` type-checks `tests/` and `scripts/` too, so a type error in a test breaks
  the container build. That is a deliberately strict gate, not an oversight.
