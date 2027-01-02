import nextCoreWebVitals from 'eslint-config-next/core-web-vitals';
import nextTypescript from 'eslint-config-next/typescript';
import vitest from '@vitest/eslint-plugin'
import playwright from 'eslint-plugin-playwright';
import testingLibrary from "eslint-plugin-testing-library";

export default [
    ...nextCoreWebVitals,
    ...nextTypescript,
    { files: ["**/src/**/*", "**/tests/**/*"] },
    {
        rules: {
            'no-console': ['error', {
                allow: ['warn', 'error', 'info'],
            }],
            "react-hooks/set-state-in-effect": "off",
            "react-hooks/immutability": "off",
            "react-hooks/incompatible-library": "off",
            "@typescript-eslint/no-unused-vars": "error",
        }
    },
    {
        // DB access only in the DAL. The ignored files are legacy: remove them here when they are migrated.
        files: ["src/**/*"],
        ignores: [
            "src/dal/**",
            "src/actions/controllers/**",
            "src/actions/dbHandlers/**",
            "src/actions/cadet/data.ts",
            "src/actions/cadet/delete.ts",
            "src/actions/validations.ts",
            "src/app/\\[locale\\]/\\[acronym\\]/admin/uniform/sizes/page.tsx",
            "src/app/\\[locale\\]/\\[acronym\\]/layout.tsx",
            "src/app/\\[locale\\]/login/page.tsx",
            "src/app/api/auth/login/route.ts",
            "src/app/api/redirects/route.ts",
        ],
        rules: {
            "no-restricted-imports": ["error", {
                paths: [{
                    name: "@/lib/db",
                    importNames: ["prisma"],
                    message: "Database access belongs in src/dal/.",
                }],
            }],
        },
    },
    {
        ...vitest.configs.recommended,
        files: ['src/**/*.test.*'],
        rules: {
            "vitest/no-conditional-expect": "warn",
        }
    },
    {
        ...testingLibrary.configs['flat/react'],
        files: ["src/**/*.test.*"],
        rules: {
            ...testingLibrary.configs['flat/react'].rules,
            'testing-library/prefer-screen-queries': "off",
            "testing-library/no-node-access": "warn",
            "@typescript-eslint/no-explicit-any": "off",
        },
    },
    {
        ...playwright.configs['flat/recommended'],
        files: ["tests/**/*.spec.*", "tests/**/setup.ts"],
        rules: {
            ...playwright.configs['flat/recommended'].rules,
            "playwright/no-wait-for-selector": "off",
            'react-hooks/rules-of-hooks': "off",
            "playwright/no-standalone-expect": "off",
            "playwright/no-conditional-in-test": "off",
            "playwright/no-conditional-expect": "off",
        },
    },
];
