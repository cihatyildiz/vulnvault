# Contributing to VulnVault

Thanks for helping. Bug reports, fixes, vulnerability templates and documentation are all
welcome.

## Before you start

- **Security problems** do not go in public issues. See [SECURITY.md](SECURITY.md).
- **Never attach real findings, client names or evidence** to an issue or pull request.
  Reproduce with the sample data (`make seed`).
- For anything larger than a small fix, open an issue first so the approach can be agreed.

## Setup

You need Docker with Compose v2, and Node 26 (`nvm use`; 22.22.2 is the minimum).

```bash
make setup   # dependencies, .env.local, browsers, containers, sample data
make check   # typecheck, lint, unit and integration tests, end-to-end tests
```

`make seed` and `make setup` truncate the database. Do not run them on an install that
holds real work.

[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) covers the commands and data model, and
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how the code is laid out.

## Pull requests

1. Branch from `main`. Nothing is committed to `main` directly.
2. Keep one change per pull request.
3. Add or update tests. Business logic lives in `lib/services/` so it can be tested directly.
4. Run `make check`, and `make rebuild` first if you changed source.
5. Update the documentation and [CHANGELOG.md](CHANGELOG.md) when behaviour changes.

## Ground rules for the code

- No outbound network calls. The app must work, and stay private, offline.
- Finding bodies contain live attack payloads. Never render them as raw HTML.
- Filesystem paths are built only in `lib/uploads.ts`.
- Comments explain why, not what.
- Dependencies are pinned to exact versions.

## Licence

Contributions are accepted under the [MIT licence](LICENSE).
