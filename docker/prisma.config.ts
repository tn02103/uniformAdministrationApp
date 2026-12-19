// Prisma config used inside the Docker image (/app/migrate).
// Same as the root prisma.config.ts, but the seed is the prebundled JS file and no .env is loaded.
import { defineConfig } from "prisma/config";

export default defineConfig({
    schema: "prisma/schema.prisma",
    migrations: {
        path: "prisma/migrations",
        seed: "node prisma/seed.mjs",
    },
    datasource: {
        url: process.env.DATABASE_URL!,
    },
});
