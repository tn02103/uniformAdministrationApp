
import { Device, PrismaClient, User } from "@/prisma/client";
import { PrismaPg } from '@prisma/adapter-pg';
import { InternalArgs } from "@prisma/client/runtime/client";

const connectionString = `${process.env.DATABASE_URL}`;
const adapter = new PrismaPg({ connectionString });

/**
 * Secrets are never loaded by default. A query that really needs one (e.g. to verify a password)
 * opts in with `omit: { <field>: false }` or `select: { <field>: true }`.
 * Careful: types built with `Prisma.<Model>GetPayload<typeof args>` do not know about this global omit.
 * Put the opt-in into those `args`, otherwise the field is typed but undefined at runtime.
 */
export const omitSecrets = {
    user: { password: true },
    twoFactorApp: { secret: true },
    device: { secretHash: true },
    refreshToken: { token: true },
    loginChallenge: { secretHash: true, codeHash: true },
    passwordResetToken: { tokenHash: true },
} as const;

const createPrismaClient = () => new PrismaClient({ adapter, omit: omitSecrets }).$extends({
    result: {
        cadet: {
            fullname: {
                needs: { firstname: true, lastname: true },
                compute(cadet) {
                    return `${cadet.firstname} ${cadet.lastname}`;
                }
            }
        },
    }
});

// Typed from the configured client: a plain `PrismaClient` type here would hide the omitted fields from TypeScript
const globalForPrisma = global as unknown as {
    prisma?: ReturnType<typeof createPrismaClient>
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

/** User as the client returns it by default (without the omitted secrets) */
export type DbUser = Omit<User, keyof typeof omitSecrets.user>;
/** Device as the client returns it by default (without the omitted secrets) */
export type DbDevice = Omit<Device, keyof typeof omitSecrets.device>;

/** Type of the configured client (global omit + extensions). Use it instead of `PrismaClient`. */
export type DbClient = typeof prisma;
/** Client inside `prisma.$transaction(async (client) => ...)`. Use it instead of `Prisma.TransactionClient`. */
export type DbTransactionClient = Parameters<Parameters<DbClient["$transaction"]>[0]>[0];

export type InternalExtensionArgs = InternalArgs<{ cadet: { fullname: true } }>

if (process.env.NODE_ENV !== 'production') {
    globalForPrisma.prisma = prisma;
}


const disconnectPrisma = async () => {
    await prisma.$disconnect();
    // no fixed code: on 'beforeExit' an exit code that is already set (e.g. failed Vitest run) must be kept
    process.exit();
};

// Only add process listeners if we're not in Edge Runtime (middleware)
if (typeof process !== 'undefined' && process.on && typeof process.on === 'function') {
    process.on('SIGINT', disconnectPrisma);
    process.on('SIGTERM', disconnectPrisma);
    process.on('beforeExit', disconnectPrisma);
}
