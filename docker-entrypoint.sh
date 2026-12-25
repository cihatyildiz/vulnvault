#!/bin/sh
# Applies pending migrations, then hands off to the container command.
#
# Compose already waits for Postgres to report healthy, so this does not poll. It fails
# loudly instead of starting an app against a schema it cannot read.
set -e

echo "[entrypoint] applying migrations…"
npm run db:migrate

if [ "${VULNVAULT_SEED_ON_START}" = "true" ]; then
  echo "[entrypoint] seeding (VULNVAULT_SEED_ON_START=true — destructive)…"
  npm run db:seed
fi

echo "[entrypoint] starting: $*"
exec "$@"
