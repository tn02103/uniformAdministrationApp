---
applyTo: src/dal/**/*.test.ts, src/dal/**/*.integration.test.ts, src/auth/**/*.test.ts, src/auth/**/*.integration.test.ts
---

# DAL Testing — Unit & Integration

## Two Test Types for DAL

| | Unit (`*.test.ts`) | Integration (`*.integration.test.ts`) |
|---|---|---|
| DB | Mocked (prisma-mock) | Real PostgreSQL |
| Speed | ~1000× faster | Slower |
| Parallelism | `fileParallelism: true` | Parallel forks, one org per worker (`MAX_FORKS`) |
| Command | `npm run test:dal:unit` | `npm run test:dal:integration` |
| Config | `vitest.dal-unit.config.ts` | `vitest.dal-integration.config.ts` |
| Setup file | `vitest/setup-dal-unit.ts` | `vitest/setup-dal-integration.ts` |

## When to Write Which

**Integration tests are the default.** Every DAL function should have an integration test that verifies actual DB behaviour.

**Simple read/write DAL functions get NO unit tests** — only integration tests. Do not add a `*.test.ts` just for coverage or to mirror the integration test.

**Unit tests** (`*.test.ts`) — only when the function contains significant internal logic NOT primarily driven by a DB call:
- Complex data transformations or business rules computed in-process (e.g., password hashing algorithm, random token generation)
- Error handling that can be triggered without a real DB (e.g., bcrypt throws)
- Do NOT write unit tests for things that are just "call Prisma and return" — test those with integration tests instead

**Integration tests** (`*.integration.test.ts`) — always required:
- Actual Prisma query behaviour (joins, relations, nested writes)
- DB constraints and transactions
- Organisation scoping — confirm other org's data is not returned
- Soft-delete filtering
- Success + error paths (e.g. duplicate key, role rejection, cross-org rejection)
- Simple CRUD with no internal logic needs integration tests only

**Example split** (`adminTriggerPasswordReset`):
- Unit: bcrypt called with 12 rounds; temp password format matches regex
- Integration: user record updated correctly; sessions invalidated; refresh tokens revoked; cross-org and role rejection

## Bug Fix Tests
Every bug fix MUST include a new test case that:
- Would have caught the bug before the fix (i.e., fails on the original code)
- Passes after the fix
- Is named to describe the bug scenario, e.g. `should not return deleted items when recdelete filter is missing`

## Unit Test Setup
Prisma and iron-session are auto-mocked by `vitest/setup-dal-unit.ts`.
The typed mock is exported under the `@test-utils/prisma-mock` alias:

```typescript
import { prismaMock } from '@test-utils/prisma-mock';

const mockFindUnique = prismaMock.uniform.findUnique;

test('returns uniform by id', async () => {
    mockFindUnique.mockResolvedValue({ id: 'abc', number: 1 });

    const result = await getUniformItem({ uniformId: 'abc' });

    expect(result?.id).toBe('abc');
    expect(mockFindUnique).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({ id: 'abc' }),
    }));
});
```

Use `afterEach(() => vi.clearAllMocks())` to reset call counts between tests.

## Integration Test Setup
Integration test files run in parallel. Like the e2e workers, every Vitest worker gets its own
organisation, so tests must take their data from `vitest/setup-dal-integration.ts`
(see `database.instructions.md` for the `StaticData` system):

- `staticData` — the worker's own org (index `VITEST_POOL_ID`, 1..`MAX_FORKS`). It is reset
  before every test file and removed afterwards by the setup file; the session mock uses it.
- `wrongOrganisation` — a second org (index 0) shared by all workers for cross-org checks.
  It is created once in `vitest/setup-dal-integration-global.ts`. **Read-only**: never modify,
  reset or remove it in a test.

```typescript
import { staticData, wrongOrganisation } from '../../../vitest/setup-dal-integration';

afterEach(() => staticData.cleanup.inspection()); // restore what the tests changed

test('returns only own org data', async () => {
    const result = await getUniformItem({ uniformId: staticData.ids.uniformIds[0][0] });
    expect(result?.id).toBe(staticData.ids.uniformIds[0][0]);
});
```

Never create `new StaticData(<index>)` in an integration test and never hardcode an index or
values derived from it (ids, `homepage0`, …) — they differ per worker. Pass `staticData.index`
to helpers that take an index, and strip index-dependent values before snapshots.

Only org indices 0..9 exist (acronym `test${index}`, max. 5 characters): 0 is the wrong org,
1..8 the workers, 9 is reserved for `scheduledAnonymization.integration.test.ts` (it changes a
second org). Queries in tests must be scoped to the worker's orgs — never compare data of the
whole table, other workers change their orgs at the same time.

## File Placement
Tests live alongside the function file:
```
src/dal/uniform/item/
    get.ts
    get.test.ts               # unit
    get.integration.test.ts   # integration
```

## Key Rules
- Use `vi.fn()`, `vi.mock()`, `vi.clearAllMocks()` — **never** `jest.*` equivalents
- The worker's data is reset before every test file — restore anything a test changes (`afterEach` cleanup/reset) so later tests in the same file start clean
- Never touch data of other orgs than the worker's `staticData`: other workers run at the same time
- Always assert that queries scoped to org A do NOT return records from org B (use `wrongOrganisation`)
- Session is mocked in unit and integration tests. Default role is `materialManager`, but can be overwritten via `global.__ROLE__`
- New feature: every acceptance criterion must have at least one test
- Changed requirement: update existing tests so they reflect the new expected behaviour
