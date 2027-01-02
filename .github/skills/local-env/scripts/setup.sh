#!/usr/bin/env bash
# Usage: setup.sh [--reset-db]
# Installs dependencies if the lockfile changed and generates the Prisma client.
# --reset-db: deletes all local data, applies all migrations and seeds. Only for a database on this computer.
set -euo pipefail

STAMP=node_modules/.cache/agent-lockfile.sha256
if ! sha256sum --check --status "$STAMP" 2>/dev/null; then
  npm install --no-audit --no-fund
  mkdir -p "$(dirname "$STAMP")"
  sha256sum package-lock.json > "$STAMP"
else
  echo "Dependencies are up to date."
fi
npx prisma generate

if [[ "${1:-}" == "--reset-db" ]]; then
  source "$(dirname "${BASH_SOURCE[0]}")/../../db-inspector/scripts/_db-url.sh"
  HOST="$(node -p 'new URL(process.env.DATABASE_URL).hostname')"
  if [[ ! "$HOST" =~ ^(localhost|127\.0\.0\.1|\[::1\])$ ]]; then
    echo "DATABASE_URL points to '${HOST}', not to this computer. Nothing was reset." >&2
    exit 1
  fi
  npx prisma migrate reset --force
  npx prisma db seed
else
  npx prisma migrate status || echo "The database does not match the migrations (see above)."
fi
