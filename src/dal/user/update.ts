import { genericSAValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { UpdateUserDALInput, UpdateUserDALSchema } from "@/zod/user";
import { unsecuredGetUserList } from "./get";
import { conflictFromWriteError, findIdentifierConflict } from "./uniqueIdentifiers";

/**
 * Updates an existing user's profile fields within the caller's organisation.
 *
 * - Requires `AuthRole.admin` and a step-up confirmation (#824).
 * - Org-scopes the target user via `userId` validation — cross-org updates are rejected.
 * - Before updating, checks that the new `username` and `email` are not already taken by
 *   a *different* user in the same organisation (parallel transaction). Returns a form-level
 *   error on conflict instead of throwing, also when a parallel request takes one of them before
 *   the write (unique constraints).
 * - On success, resets `failedLoginCount` to 0 (unlocks any login-lockout state).
 *
 * @param data - Validated payload: `id`, `username`, `email`, `name`, `role`, `active`.
 * @returns `undefined` on success, or one of the following error shapes:
 *   - `{ error: { formElement: "username"; message: "user.username.duplication" } }` — username taken by another user
 *   - `{ error: { formElement: "email"; message: "user.email.duplication" } }` — email taken by another user
 *   - `{ error: { formElement: "role"; message: "user.role.selfChange" } }` — admin tried to change their own role
 * @throws {Error} If the record does not exist or does not belong to the caller's organisation.
 */
export const updateUser = (data: UpdateUserDALInput) =>
    genericSAValidator(AuthRole.admin, data, UpdateUserDALSchema, { userId: data.id }, { requireStepUp: true })
        .then(async ([{ organisationId, id: sessionUserId }, { id, username, email, name, role, active }]) => {
            if (sessionUserId === id) {
                const currentUser = await prisma.user.findUnique({
                    where: { id, organisationId },
                    select: { role: true },
                });
                if (currentUser && currentUser.role !== role) {
                    return { error: { formElement: "role", message: "user.role.selfChange" } };
                }
            }

            const identifiers = { organisationId, username, email, ignoreUserId: id };
            const conflict = await findIdentifierConflict(identifiers);
            if (conflict) return conflict;

            try {
                await prisma.user.update({
                    where: { id, organisationId },
                    data: { username, email, name, role, active, failedLoginCount: 0 },
                });
            } catch (e) {
                return conflictFromWriteError(e, identifiers);
            }
            return unsecuredGetUserList(organisationId);
        });
