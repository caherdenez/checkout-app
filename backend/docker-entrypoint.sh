#!/bin/sh
# Container entrypoint: prepare the database, then start the API.
#   RUN_MIGRATIONS=false  skip the migration (when it is a separate release step)
#   SEED_ON_START=true    insert the demo products if missing (idempotent)
set -e

if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  node dist/infrastructure/persistence/migrate.js
fi
if [ "${SEED_ON_START:-false}" = "true" ]; then
  node dist/infrastructure/persistence/seed.js
fi

exec node dist/main.js
