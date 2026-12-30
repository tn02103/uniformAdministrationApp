import { passwordValidationPattern } from "@/lib/validations";
import { z } from "zod";

// ####### BASE SCHEMAS #######
const requiredString = z.string({ message: "string.required" }).trim().min(1, "string.required");

/** Trimmed and lowercased: emails are stored and looked up in this form */
export const emailSchema = z.string().trim().toLowerCase().min(1, "string.required").email("string.email");

const newPasswordSchema = requiredString.regex(passwordValidationPattern, "custom.auth.password.requirements");
const passwordConfirmationRefine = (data: { newPassword: string; confirmPassword: string }, ctx: z.RefinementCtx) => {
    if (data.newPassword !== data.confirmPassword) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "custom.auth.password.mismatch",
            path: ["confirmPassword"],
        });
    }
};

export const twoFactorAppName = z.string().min(1, "string.required").max(20, "string.max;value:20");
/** 6-digit second-factor code. Messages are keys of `common.error` (format `<key>;<param>:<value>`). */
export const twoFactorCodeSchema = z.string({ message: "string.required" })
    .trim()
    .min(1, "string.required")
    .length(6, "string.lengthRequired;value:6")
    .regex(/^\d+$/, "string.numeric");

// ####### EXPORT FORM-SCHEMAS #######
// LOGIN
/** Password step of the login */
export const LoginPasswordFormSchema = z.object({
    organisationId: requiredString.uuid(),
    /** Username or email. Normalised here once (trim + lowercase): usernames and emails are stored lowercased */
    identifier: requiredString.toLowerCase(),
    password: requiredString,
});
export type LoginPasswordFormType = z.infer<typeof LoginPasswordFormSchema>;

/** MFA step of the login: the challenge comes from the httpOnly challenge cookie, the password is not resent */
export const LoginMfaFormSchema = z.object({
    method: z.union([z.literal("email"), z.string().uuid()]),
    code: twoFactorCodeSchema,
});
export type LoginMfaFormType = z.infer<typeof LoginMfaFormSchema>;

// SELF SERVICE PASSWORD CHANGE
export const SelfServiceChangePasswordFormSchema = z.object({
    currentPassword: requiredString,
    newPassword: newPasswordSchema,
    confirmPassword: requiredString,
}).superRefine(passwordConfirmationRefine);
export type SelfServiceChangePasswordFormType = z.infer<typeof SelfServiceChangePasswordFormSchema>;

export const SelfServiceChangePasswordDALSchema = z.object({
    currentPassword: requiredString,
    newPassword: newPasswordSchema,
});
export type SelfServiceChangePasswordDALType = z.infer<typeof SelfServiceChangePasswordDALSchema>;

// FORGOT PASSWORD & RESET PASSWORD
export const ForgotPasswordSchema = z.object({
    organisationId: requiredString.uuid(),
    email: requiredString.toLowerCase().email("string.emailValidation"),
});
export type ForgotPasswordType = z.infer<typeof ForgotPasswordSchema>;

export const ResetPasswordDALSchema = z.object({
    token: requiredString,
    newPassword: newPasswordSchema,
});
export type ResetPasswordDALType = z.infer<typeof ResetPasswordDALSchema>;
export const ResetPasswordFormSchema = ResetPasswordDALSchema.extend({
    confirmPassword: requiredString,
}).superRefine(passwordConfirmationRefine);
export type ResetPasswordFormType = z.infer<typeof ResetPasswordFormSchema>;

// FORCED PASSWORD CHANGE (after admin reset)
export const ForcedChangePasswordFormSchema = z.object({
    newPassword: newPasswordSchema,
    confirmPassword: requiredString,
}).superRefine(passwordConfirmationRefine);
export type ForcedChangePasswordFormType = z.infer<typeof ForcedChangePasswordFormSchema>;

export const ForcedChangePasswordDALSchema = z.object({
    newPassword: newPasswordSchema,
});
export type ForcedChangePasswordDALType = z.infer<typeof ForcedChangePasswordDALSchema>;

// TWO FACTOR AUTHENTICATION
export const TwoFactorFormSchema = z.object({
    token: twoFactorCodeSchema,
});
export type TwoFactorFormType = z.infer<typeof TwoFactorFormSchema>;

// STEP-UP RE-AUTHENTICATION (#824)
/** The credential is a TOTP code or the password: the server decides which one applies to the user */
export const StepUpSchema = z.object({
    credential: requiredString,
});
export type StepUpInput = z.infer<typeof StepUpSchema>;
export const StepUpTotpFormSchema = z.object({
    credential: twoFactorCodeSchema,
});

// MFA DAL
export const mfaMethodSchema = z.union([z.literal("email"), z.string().uuid()]);
export type MfaMethod = z.infer<typeof mfaMethodSchema>;

export const removeMfaAppSchema = z.object({
    appId: z.string().uuid(),
});
export type RemoveMfaAppInput = z.infer<typeof removeMfaAppSchema>;

export const adminGetMfaAppsSchema = z.object({
    userId: z.string().uuid(),
});
export type AdminGetMfaAppsInput = z.infer<typeof adminGetMfaAppsSchema>;

export const adminRemoveMfaAppSchema = z.object({
    userId: z.string().uuid(),
    appId: z.string().uuid(),
});
export type AdminRemoveMfaAppInput = z.infer<typeof adminRemoveMfaAppSchema>;

export const setDefaultMfaMethodSchema = z.object({
    method: mfaMethodSchema,
});
export type SetDefaultMfaMethodInput = z.infer<typeof setDefaultMfaMethodSchema>;

export const toggleUserMfaSchema = z.object({
    enabled: z.boolean(),
});
export type ToggleUserMfaInput = z.infer<typeof toggleUserMfaSchema>;

// Refresh request (#494)
/**
 * Headers of POST /api/auth/refresh. The idempotency key (a UUID kept in the memory of the owner tab) and the attempt
 * counter are sent together or not at all.
 */
export const RefreshRequestHeadersSchema = z.union([
    z.object({
        idempotencyKey: z.uuid(),
        attempt: z.coerce.number().int().min(1).max(10_000),
    }),
    z.object({
        idempotencyKey: z.null(),
        attempt: z.null(),
    }),
]);
export type RefreshRequestHeaders = z.infer<typeof RefreshRequestHeadersSchema>;
