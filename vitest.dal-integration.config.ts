import { defineProject } from 'vitest/config';
import path from 'path';
import { MAX_FORKS } from './vitest/dal-integration-constants';

export default defineProject({
    test: {
        name: 'DAL-Integration',
        environment: 'node',
        globals: true,

        // Creates the shared "wrong assosiation" once, before any worker starts
        globalSetup: [
            './vitest/setup-dal-integration-global.ts',
        ],

        setupFiles: [
            'dotenv/config',
            './vitest/setup-dal-integration.ts',
        ],

        include: [
            'src/dal/**/*.integration.test.[jt]s?(x)',
        ],

        // Files run in parallel: every worker uses its own assosiation (see setup-dal-integration.ts)
        pool: 'forks',
        maxWorkers: MAX_FORKS,
    },
    resolve: {
        alias: [
            // More specific alias must come first
            { find: /^@\/prisma\/(.*)/, replacement: path.resolve(import.meta.dirname, 'prisma/generated/$1') },
            { find: /^@\/(.*)/, replacement: path.resolve(import.meta.dirname, 'src/$1') },
            // Replace ioredis with in-memory mock in tests
            { find: 'ioredis', replacement: path.resolve(import.meta.dirname, 'node_modules/ioredis-mock') },
        ],
    },
});
