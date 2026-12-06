import 'dotenv/config';
import { vi, beforeAll, afterAll } from 'vitest';
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { StaticData } from "../tests/_playwrightConfig/testData/staticDataLoader";
import { WRONG_ORG_INDEX } from "./dal-integration-constants";

// Mock server-only package to allow server components in test environment
vi.mock('server-only', () => ({}));

// Each fork worker gets its own isolated assosiation, like the e2e workers do.
// VITEST_POOL_ID is stable per pool slot (1 .. maxWorkers), so test files running in
// parallel never share an assosiation. VITEST_WORKER_ID is an ever-increasing counter
// and must NOT be used here.
// The wrong assosiation lives at index 0 and is created once in setup-dal-integration-global.ts.
const workerIndex = Number(process.env.VITEST_POOL_ID ?? '1');

const staticData = new StaticData(workerIndex);
const wrongAssosiation = new StaticData(WRONG_ORG_INDEX);

// The data is reset before every test file, so a file never sees leftovers of another one.
beforeAll(async () => {
    await staticData.resetData();
});

afterAll(async () => {
    try {
        await staticData.cleanup.removeAssosiation();
    } catch {
        // Ignore cleanup errors
    }
    await prisma.$disconnect();
});

// Mock authentication for DAL integration tests
vi.mock('@/lib/ironSession', () => ({
    getIronSession: vi.fn(() => {
        const role = global.__ROLE__ ?? AuthRole.materialManager;
        const assosiation = global.__ASSOSIATION__ ?? staticData.fk_assosiation;
        return {
            user: {
                name: 'VK Verwaltung',
                username: global.__USERNAME__ ?? 'mana',
                assosiation: assosiation,
                acronym: staticData.data.assosiation.acronym,
                role: role,
            }
        }
    }),
}));

// Mock Next.js cache functions
vi.mock('next/cache', () => ({
    unstable_cache: vi.fn((fn) => fn),
    revalidateTag: vi.fn(),
    revalidatePath: vi.fn(),
}));

// Export static data for use in tests
export { staticData, wrongAssosiation };
