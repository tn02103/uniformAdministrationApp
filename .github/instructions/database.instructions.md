---
applyTo: "prisma/schema.prisma, prisma/migrations/**, prisma/seed.ts, tests/_playwrightConfig/testData/**"
paths: ["prisma/schema.prisma", "prisma/migrations/**", "prisma/seed.ts", "tests/_playwrightConfig/testData/**"]
description: "Use when working with Prisma schema, creating or modifying migrations, updating seed data, or changing staticDataGenerator or staticDataLoader"
---

# Database — Rules & Patterns

## Multi-tenancy
Every model that belongs to an assosiation has an `fk_assosiation` column (mapped to `assosiation_id` in the DB).
- **New code**: use field name `fk_assosiation`
- **Rule**: every Prisma query MUST include `fk_assosiation` (or reach it via a relation) in the `where` clause

## Soft Delete
Models with soft delete: `Uniform`, `UniformType`, `UniformGeneration`, `Cadet`, `Material`, `MaterialGroup`.
- Field: `recdelete` (DateTime?, nullable) — null = active
- Companion: `recdeleteUser` (string?) — who deleted it
- Rule: always add `recdelete: null` to `where` clauses on these models unless explicitly querying deleted records

## Complex Prisma Types
When a query shape is reused across multiple DAL functions, define it in `src/types/`:
```typescript
// src/types/globalUniformTypes.ts
export const uniformArgs = Prisma.validator<Prisma.UniformDefaultArgs>()({
    include: { type: true, generation: true, size: true },
});
export type UniformWithDetails = Prisma.UniformGetPayload<typeof uniformArgs>;
```
Import the args constant into Prisma queries to ensure type consistency.

## Migrations

### Workflow
1. Edit `prisma/schema.prisma`
2. Run `npx prisma generate` (updates Prisma Client types)
3. Adapt `StaticData` if new/changed models affect test data (see below)
4. Run `npx prisma migrate dev --name <name>` to create the migration
5. Verify the migration with the `db-inspector` skill and the changed `StaticData` with an integration test

### Naming convention
- Work-in-progress: prefix with `snapshot_`, e.g. `snapshot_add_storage_unit`
- Finalized: rename to descriptive snake_case, e.g. `add_storage_unit` (when feature is complete and PR merged)

### Safety
- `prisma migrate reset` deletes all data: only on a local database and only after the user agreed
- Never run `prisma migrate deploy` against another stage: the release does that
- If `migrate dev` reports drift or data loss, stop and ask
- For views, indexes and functions the Prisma checks are not enough: check the catalog with `db-inspector`

## Static Test Data (seed for dev, integration tests, E2E)

### Files
- `tests/_playwrightConfig/testData/staticDataGenerator.ts` — pure data generation, typed objects with deterministic UUIDs
- `tests/_playwrightConfig/testData/staticDataLoader.ts` — loads data into DB, exposes `StaticData` class

### `StaticData` class
```typescript
const staticData = new StaticData(0); // index 0–99 → each index = separate org
await staticData.resetData();         // wipe + reload full dataset for this org
await staticData.cleanup.removeAssosiation(); // full teardown
```
`staticData.ids` exposes all known UUIDs (cadetIds, uniformIds, etc.) for use in assertions.

### When schema changes, StaticData MUST be updated
1. Add new model data to `StaticDataGenerator` with deterministic UUIDs
2. Add loader method to `StaticDataLoader`
3. Add cleanup method to `StaticDataCleanup`
4. Call new loader in `StaticDataLoader.all()`
5. Validate it with an integration test: they load `StaticData` into the database. `prisma db seed` works only on an empty database, so only after a reset the user agreed to. CI runs it for every PR
