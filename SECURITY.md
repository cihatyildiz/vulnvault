# Security policy

VulnVault is a single-user, local-first tool that runs on loopback with no authentication.
Its threat model is that **the data it stores is hostile** — finding bodies contain live
exploit payloads — while the operator is trusted. The controls built around that, and the
tests that prove each one, are documented in [docs/SECURITY.md](docs/SECURITY.md).

## Reporting a vulnerability

If you find a way for stored content to execute, escape the uploads directory, or leave
the machine during export, please report it privately rather than opening a public issue.
Open the repository's **Security** tab and choose **Report a vulnerability**, or contact
the maintainer directly.

Include the payload or steps that demonstrate it. Reports that reproduce against the
seeded sample data (`make seed`) are fastest to confirm. Never include real findings or client
data. Fixes go to the latest `main`; you can expect an acknowledgement within a week.

## Scope

In scope: anything that undermines the controls in docs/SECURITY.md — Markdown rendering,
upload handling, path containment, PDF export egress, severity integrity, or the read-only
guarantee on archived projects.

Out of scope: the absence of authentication and network exposure. Those are deliberate —
the app binds to 127.0.0.1 only and is not designed to be reachable by anyone but the
person at the keyboard.
