# Uniform Administration App - Agent Instructions

## Purpose
Multi-tenant web application for managing uniform inventory and inspections for non-profit organizations. Each organization's data is fully isolated.

## Tech Stack
- Next.js 16 (App Router), React 19 - PostgreSQL via Prisma 7 - iron-session - Zod - react-hook-form - Bootstrap 5
- Testing: Vitest (unit + integration), Playwright (E2E)

## Multi-tenancy - CRITICAL
Every database query MUST be scoped to `fk_assosiation`. Never query without an org filter. All IDs passed from the frontend must be validated to belong to the user's organisation before use - enforced via `genericSAValidator` in every DAL function.

## Key Directories
```
src/dal/          # ALL DB access goes here - never import prisma elsewhere
src/app/          # Next.js App Router pages and page-specific components
src/components/   # Global reusable components
src/dataFetcher/  # SWR hooks (use* functions)
src/zod/          # Shared Zod schemas (frontend + DAL)
src/types/        # Complex Prisma type definitions
src/lib/          # Singletons: db.ts (prisma), ironSession.ts, AuthRoles.ts
src/actions/      # LEGACY - do not add new code here
prisma/           # schema.prisma, migrations/, seed.ts
tests/            # Playwright E2E tests and shared test data
```

## Legacy Code (never create new)
- `src/actions/controllers/` and `src/actions/dbHandlers/` - deprecated, migrate to `src/dal/` when touching
- `_index.ts` export files - deprecated, use `index.ts`

## Checks
Use the `run-tests` skill instead of the npm scripts: it prints only failures.
```bash
node .github/skills/run-tests/scripts/run.mjs <unit|integration|components|e2e|lint|types|build> [file filter]
```
While working, run only the affected test files. The full E2E suite runs in CI.

## Git
- Branches: `feature/#<n>-<slug>`, `bugfix/#<n>-<slug>` from `develop` or the epic branch (`branch-manager` skill)
- Commits and PR titles: `feat:#<n> ...` / `bugfix:#<n> ...`, in English
- Stage files by name, never `git add -A` or `git add .`: the folder may contain private untracked files
- Never push to `main`, `develop`, `release` or `releases/*`, never merge a PR
- A PR description lists only checks that really ran, with their result

## Agents
Plan and write code in the main session, across all layers. Delegate only this, without asking first:
- `test-runner`: broad test runs, or failures that need long logs
- `reviewer`: once before a PR is opened, and to re-check its findings. For updates of a PR only if logic in the DAL, permissions or migrations changed
<!-- DISABLED until the public docs are revised, do not use it for now:
- `docs-writer`: when a change is visible to users of the app
-->

The public docs in `src/app/[locale]/docs` are outdated. Do not update them as part of other work.

## Workflows
Started by the user: `/refine-ticket <n>`, `/implement-ticket <n>`, `/update-pr <pr>`, `/fix-conflicts [pr]`, `/security-patch`. If the user asks for one of these in other words, follow the matching file `.claude/skills/<name>/SKILL.md`.

## Shared configuration
Rules and tool skills live in `.github/instructions/` and `.github/skills/`; `.claude/rules/` and `.claude/skills/` link to them. Edit the files in `.github/`. Only the workflows are real folders in `.claude/skills/`. A new rule needs `applyTo` (Copilot) and `paths` (Claude) with the same patterns, and a link.
