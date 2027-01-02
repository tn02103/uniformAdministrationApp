#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "Usage: bash .github/skills/db-inspector/scripts/query.sh \"SELECT ...\"" >&2
  exit 1
fi

SQL="$1"

source "$(dirname "${BASH_SOURCE[0]}")/_db-url.sh"

if ! grep -qiE '^\s*(select|with)\b' <<< "$SQL"; then
  echo "Only read-only SELECT/WITH queries are allowed by this helper." >&2
  exit 1
fi

if grep -qiE '\b(insert|update|delete|alter|drop|truncate|grant|revoke|create)\b' <<< "$SQL"; then
  echo "Potentially mutating SQL detected. Blocked by safety rule." >&2
  exit 1
fi

# The database enforces read-only as well, the checks above are only the first line
PGOPTIONS="-c default_transaction_read_only=on" psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "$SQL"
