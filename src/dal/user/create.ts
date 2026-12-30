import { genericSAValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { hash } from "bcrypt";
import { generateTempPassword } from "./passwordReset";
import { conflictFromWriteError, findIdentifierConflict } from "./uniqueIdentifiers";
import { UserFormInput, UserFormSchema } from "@/zod/user";

/**
 * Creates a new user within the caller's organisation.
 *
 * - Requires `AuthRole.admin` and a step-up confirmation (#824).
 * - Before creating, checks for duplicate `username` and `email` within the organisation
 *   in a single parallel transaction. Returns a form-level error on conflict instead of throwing,
 *   also when a parallel request takes one of them before the write (unique constraints).
 * - Generates a temporary password, hashes it (bcrypt, 12 rounds), and sets `changePasswordOnLogin: true`
 *   so the user must change their password on first login.
 *
 * @param data - Validated payload: `username`, `email`, `name`, `role`, `active`.
 * @returns `{success: true, tempPassword: string }` on success, or one of the following error shapes:
 *   - `{ error: { formElement: "username"; message: "user.username.duplication" } }` — username already taken
 *   - `{ error: { formElement: "email"; message: "user.email.duplication" } }` — email already taken
 */
export const createUser = (data: UserFormInput) =>
    genericSAValidator(AuthRole.admin, data, UserFormSchema, {}, { requireStepUp: true })
        .then(async ([{ organisationId }, validatedData]) => {
            const identifiers = { organisationId, username: validatedData.username, email: validatedData.email };
            const conflict = await findIdentifierConflict(identifiers);
            if (conflict) return conflict;

            const tempPassword = generateTempPassword();
            const hashedPassword = await hash(tempPassword, 12);
            try {
                await prisma.user.create({
                    data: {
                        username: validatedData.username,
                        email: validatedData.email,
                        name: validatedData.name,
                        role: validatedData.role,
                        active: validatedData.active,
                        password: hashedPassword,
                        changePasswordOnLogin: true,
                        organisationId,
                    },
                });
            } catch (e) {
                return conflictFromWriteError(e, identifiers);
            }
            return { success: true, tempPassword };
        });
