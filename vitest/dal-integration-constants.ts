/**
 * Shared constants for parallel DAL integration test execution.
 *
 * MAX_FORKS controls both the Vitest fork pool size and the org-index layout:
 *   - Wrong org (static): index 0 — created once in globalSetup, never modified by tests
 *   - Worker orgs:        VITEST_POOL_ID → indices 1 .. MAX_FORKS (POOL_ID is 1-indexed)
 *
 * Only indices 0..9 work: the org acronym `test${index}` is limited to 5 characters.
 * So MAX_FORKS can be at most 8, as index 9 is reserved below.
 */
export const MAX_FORKS = 8;
export const WRONG_ORG_INDEX = 0;

/**
 * Index 9 (above MAX_FORKS) is reserved for scheduledAnonymization.integration.test.ts, which must
 * change a second org (the shared wrong org at index 0 is read-only). Use it in no other file.
 */
export const SCHEDULED_ANONYMIZATION_SECOND_ORG_INDEX = 9;
