import 'dotenv/config';
import { prisma } from '@/lib/db';
import { StaticData } from '../tests/_playwrightConfig/testData/staticDataLoader';
import { WRONG_ORG_INDEX } from './dal-integration-constants';

/**
 * Vitest globalSetup — runs once in the main process before any worker starts.
 *
 * Responsible for the wrong-assosiation (index 0) lifecycle only.
 * Each worker manages its own assosiation (indices 1..MAX_FORKS) via setup-dal-integration.ts.
 */
export async function setup() {
    const wrongAssosiation = new StaticData(WRONG_ORG_INDEX);
    await wrongAssosiation.resetData();
}

export async function teardown() {
    try {
        const wrongAssosiation = new StaticData(WRONG_ORG_INDEX);
        await wrongAssosiation.cleanup.removeAssosiation();
    } catch {
        // Ignore cleanup errors — the assosiation may already be gone
    }
    await prisma.$disconnect();
}
