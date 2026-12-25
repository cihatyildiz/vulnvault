<p align="center">
  <img src="docs/screenshots/banner.png" alt="VulnVault: keep your findings in order. Make pentest and bug bounty reports on your own computer.">
</p>

<h1 align="center">VulnVault</h1>

<p align="center">
  Track pentest and bug bounty findings and produce client-ready reports, entirely on your own machine.
</p>

<p align="center">
  <a href="https://github.com/cihatyildiz/vulnvault/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/cihatyildiz/vulnvault/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="Licence: MIT" src="https://img.shields.io/badge/licence-MIT-blue.svg"></a>
  <a href="CONTRIBUTING.md"><img alt="PRs welcome" src="https://img.shields.io/badge/PRs-welcome-brightgreen.svg"></a>
</p>

![Dashboard with sample projects](docs/screenshots/dashboard.png)

> [!WARNING]
> VulnVault is a **single-user tool with no authentication**. Run it on your own machine
> and never expose it to a network.

## Features

- **One project, many disciplines**: web, API, network, mobile, wireless, social
  engineering, physical, red team, code review, cloud, threat modelling and compliance,
  each finding with the attributes of its own discipline.
- **Fast finding workspace** with autosave, evidence upload and a guided CVSS v3.1 / v4.0
  calculator.
- **Knowledge base** of reusable write-ups with `{{variable}}` placeholders.
- **Reports** in PDF, DOCX and Markdown, with editable layouts and a cover logo.
- **Engagement lifecycle** from scoping to retest, with retention dates and purge.
- **Useful for bug bounty hunters**: keep evidence, CVSS scores and reusable write-ups
  together, then adapt the Markdown export for your submission. There is no submission to
  bounty platforms and no payout tracking.
- **Local by design**: your data stays in a Postgres volume and a folder on disk. No
  accounts, no telemetry, no outbound calls from report export.

## Screenshots

| Finding workspace | CVSS calculator |
| --- | --- |
| ![Finding workspace](docs/screenshots/workspace.png) | ![CVSS calculator](docs/screenshots/cvss-calculator.png) |
| **Report builder** | **Report preview** |
| ![Report builder](docs/screenshots/report-builder.png) | ![Report preview](docs/screenshots/report-preview.png) |

| Knowledge base | Full-text search |
| --- | --- |
| ![Knowledge base](docs/screenshots/knowledge-base.png) | ![Search](docs/screenshots/search.png) |
| **Report layouts** | **Retention and purge** |
| ![Report layouts](docs/screenshots/report-layouts.png) | ![Retention](docs/screenshots/retention.png) |

All screenshots show fictional sample data.

## Quick start

You need Docker with Compose v2, `make`, and Node 22.22.2 or newer (`.nvmrc` pins 26).

```bash
git clone https://github.com/cihatyildiz/vulnvault.git
cd vulnvault
make setup
```

Then open <http://127.0.0.1:3000>. `make setup` loads sample data, which **truncates** the
database, so use it for the first install only. Afterwards use `make up` and `make down`.

Without Node, to start empty:

```bash
cp env.example .env.local
docker compose up -d --wait
```

On Linux, the app runs as uid 1000 and needs to write to `./data`:

```bash
mkdir -p data/uploads && sudo chown -R 1000:1000 data
```

## Your data

Findings live in the `vulnvault-pgdata` Docker volume and evidence in `./data`. Neither is
encrypted by the app, so use an encrypted disk. Move or back up work from **Settings**,
which exports and restores a zip bundle. `docker compose down -v` deletes the database
permanently.

## Documentation

| Document | Contents |
| --- | --- |
| [Development](docs/DEVELOPMENT.md) | Commands, data model, exports, versions |
| [Architecture](docs/ARCHITECTURE.md) | How the code is laid out |
| [Security controls](docs/SECURITY.md) | What protects your findings, and why |

Built with Next.js, TypeScript, PostgreSQL, Drizzle and Puppeteer.

## Status and roadmap

Pre-release. See the [milestones](https://github.com/cihatyildiz/vulnvault/milestones) and
[issues](https://github.com/cihatyildiz/vulnvault/issues).

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) and the
[code of conduct](CODE_OF_CONDUCT.md). Report vulnerabilities as described in
[SECURITY.md](SECURITY.md).

## Licence

[MIT](LICENSE) © 2026 Cihat Yildiz
