---
name: run-tests
description: "Run tests, lint, type check or build with short output. Use for every check in this repository instead of the npm scripts: prints only the result and the failures, the full output goes to a log file."
---

# Run tests

```bash
node .github/skills/run-tests/scripts/run.mjs <suite> [filters or runner options]
```

| Suite | Checks | Needs |
|---|---|---|
| `unit` | DAL unit tests | - |
| `integration` | DAL integration tests | local database, migrated |
| `components` | component tests | - |
| `e2e` | Playwright | database and a current `build` |
| `lint`, `types`, `build` | ESLint, TypeScript, build for E2E | - |

Examples: `run.mjs integration resignation`, `run.mjs components -t "shows error"`, `run.mjs e2e tests/e2e/cadet --project=<name from playwright.config.ts>`, `run.mjs lint src/dal/cadet`.

## Rules
- Run the affected files first, then the whole suite of the changed layer once at the end.
- `unit`, `lint`, `types` and `components` can run at the same time. `integration` and `e2e` share the database: never run them at the same time.
- `e2e` starts its own server on port 3019. It refuses to run if that port is in use or the build is outdated. Do not work around it: stop only a server you started, else ask.
- Ports 3020-3022 are reserved for the user: never start or stop a server there.
- Report a check as passed only if it printed `PASS`.
