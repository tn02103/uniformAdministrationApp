/**
 * Data layer of auth: one namespace per object (table and its cookie).
 * Server-only and internal: never re-export from a "use server" file. The calling workflow validates the user.
 * Data modules import their siblings directly (`./session`), never through this index.
 */
import * as AccessTokens from "./accessToken";
import * as AuditLogs from "./auditLog";
import * as Db from "./db";
import * as Devices from "./device";
import * as LoginChallenges from "./loginChallenge";
import * as PasswordResetTokens from "./passwordResetToken";
import * as RefreshTokens from "./refreshToken";
import * as Sessions from "./session";
import * as TwoFactorApps from "./twoFactorApp";
import * as Users from "./user";

export {
    AccessTokens,
    AuditLogs,
    Db,
    Devices,
    LoginChallenges,
    PasswordResetTokens,
    RefreshTokens,
    Sessions,
    TwoFactorApps,
    Users,
};
