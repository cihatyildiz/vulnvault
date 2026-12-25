# Releasing

1. Move the `Unreleased` notes in `CHANGELOG.md` under the new version, and set the same
   version in `package.json`. Merge that through a pull request.
2. Tag `main` and push the tag:

   ```bash
   git tag v1.0.0 && git push origin v1.0.0
   ```

The release workflow builds the image for amd64 and arm64, publishes it to
`ghcr.io/cihatyildiz/vulnvault` and creates the GitHub release.

Upgrading an install is `git pull && make rebuild`; database migrations run on start.
Export a backup from **Settings** first.

## Ports

The app and database publish on loopback ports 3000 and 55432. Change them with
`VULNVAULT_PORT` and `VULNVAULT_DB_PORT` (the latter also needs `DATABASE_URL` in
`.env.local` updated).
