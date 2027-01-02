# Sourced by the other scripts. Sets DATABASE_URL the way Prisma does: environment first, then .env.
# .env is parsed, never sourced: values may contain characters that the shell would execute or print.
DATABASE_URL="$(node -e '
  const fs = require("node:fs");
  const { parseEnv } = require("node:util");
  let value = process.env.DATABASE_URL;
  if (!value && fs.existsSync(".env")) value = parseEnv(fs.readFileSync(".env", "utf8")).DATABASE_URL;
  if (!value) process.exit(0);
  const url = new URL(value);
  // Prisma-only parameters that psql rejects
  for (const key of ["schema", "connection_limit", "pool_timeout", "pgbouncer"]) url.searchParams.delete(key);
  console.log(url.toString());
' 2>/dev/null || true)"
export DATABASE_URL

if [[ -z "$DATABASE_URL" ]]; then
  echo "DATABASE_URL is missing or invalid (environment or .env)." >&2
  exit 1
fi
if ! command -v psql >/dev/null 2>&1; then
  echo "psql is not installed or not in PATH." >&2
  exit 1
fi
