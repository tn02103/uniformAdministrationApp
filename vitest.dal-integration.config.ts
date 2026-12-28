import { defineProject } from 'vitest/config';
import path from 'path';
import { MAX_FORKS } from './vitest/dal-integration-constants';

export default defineProject({
    test: {
        name: 'DAL-Integration',
        environment: 'node',
        globals: true,

        // Creates the shared "wrong organisation" once, before any worker starts
        globalSetup: [
            './vitest/setup-dal-integration-global.ts',
        ],

        setupFiles: [
            'dotenv/config',
            './vitest/setup-dal-integration.ts',
        ],

        include: [
            'src/dal/**/*.integration.test.[jt]s?(x)',
            'src/auth/**/*.integration.test.[jt]s?(x)',
        ],

        // Files run in parallel: every worker uses its own organisation (see setup-dal-integration.ts)
        pool: 'forks',
        maxWorkers: MAX_FORKS,
    },
    resolve: {
        alias: [
            // More specific alias must come first
            { find: /^@\/prisma\/(.*)/, replacement: path.resolve(import.meta.dirname, 'prisma/generated/$1') },
            // Stub JSX email modules — must be before the generic @/ alias, otherwise
            // @/lib/email/emailToken gets resolved to src/lib/email/emailToken first
            // and the more specific stubs never match.
            // next-international/server loads the real server-only package (vi.mock does not reach node_modules).
            // Every action loads it through "@/auth" (requestReset).
            { find: /^@\/lib\/locales\/config$/, replacement: path.resolve(import.meta.dirname, 'vitest/helpers/localeStubs.ts') },
            { find: /^@\/lib\/email\/emailToken$/, replacement: path.resolve(import.meta.dirname, 'vitest/helpers/emailStubs.ts') },
            { find: /^@\/lib\/email\/refreshTokenReuseConfirmed$/, replacement: path.resolve(import.meta.dirname, 'vitest/helpers/emailStubs.ts') },
            { find: /^@\/lib\/email\/userBlockedEmail$/, replacement: path.resolve(import.meta.dirname, 'vitest/helpers/emailStubs.ts') },
            { find: /^@\/lib\/email\/passwordCompromisedEmail$/, replacement: path.resolve(import.meta.dirname, 'vitest/helpers/emailStubs.ts') },
            { find: /^@\/lib\/email\/newLoginEmail$/, replacement: path.resolve(import.meta.dirname, 'vitest/helpers/emailStubs.ts') },
            { find: /^@\/lib\/email\/mfaAppRemovedByAdminEmail$/, replacement: path.resolve(import.meta.dirname, 'vitest/helpers/emailStubs.ts') },
            { find: /^@\/lib\/email\/inspectionReview$/, replacement: path.resolve(import.meta.dirname, 'vitest/helpers/emailStubs.ts') },
            { find: /^@\/(.*)/, replacement: path.resolve(import.meta.dirname, 'src/$1') },
            // Replace ioredis with in-memory mock in tests
            { find: 'ioredis', replacement: path.resolve(import.meta.dirname, 'node_modules/ioredis-mock') },
        ],
    },
});
