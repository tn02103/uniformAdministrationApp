
import { clearStaleAuthCookies, getClientInfo, getStepUpMethod, LogDebugLevel, IronSessionUser, getIronSession, AuditLogs } from "@/auth";
import { PasswordChangeRequiredException, UnauthorizedException } from "@/errors/CustomException";
import { StepUpRequiredException } from "@/errors/StepUpRequiredException";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { getCurrentLocale } from "@/lib/locales/config";
import { redirect } from "next/navigation";
import { cache } from "react";
import { z } from "zod";

export type SAValidatorOptions = {
    /**
     * Allows the action while the user has to change the password (`changePasswordOnLogin`).
     * Only for the forced change-password action itself.
     */
    allowWhenPasswordChangeRequired?: boolean;
    /**
     * Sensitive action (#824): the user must have confirmed their identity in this session within the last
     * `AuthConfig.stepUp.validMinutes`. Checked before the input is validated: a value derived from the input must
     * require the step-up for everything except the known harmless value.
     * Call the action in the browser with `useStepUp`, which shows the confirmation dialog.
     */
    requireStepUp?: boolean;
}

type OrganisationValidationDataType = {
    userId?: string | string[],
    cadetId?: string | string[],
    uniformId?: string | string[],
    uniformTypeId?: string | string[],
    uniformGenerationId?: string | string[],
    uniformSizelistId?: string | string[] | null,
    uniformSizeId?: string | string[], 
    materialId?: string | (string | undefined)[],
    materialGroupId?: string | string[],
    deficiencytypeId?: string | string[],
    deficiencyId?: string | string[],
    inspectionId?: string | string[],
    storageUnitId?: string | string[],
    resignationProcessId?: string | string[],
    resignationProcessTemplateId?: string | string[],
    twoFactorAppId?: string | string[],
}

function organisationValidator(organisationValidations: OrganisationValidationDataType, organisationId: string) {
    const validationPromises: Promise<object>[] = [];
    const validate = (ids: string | (string | undefined)[], validator: (id: string, organisationId: string) => Promise<object>) => {
        if (Array.isArray(ids)) {
            validationPromises.push(
                ...ids.filter(id => id != undefined).map((id) => validator(id as string, organisationId))
            );
        } else {
            validationPromises.push(
                validator(ids, organisationId)
            );
        }
    }

    if (organisationValidations.userId) {
        validate(organisationValidations.userId, validateUserOrganisation);
    }

    if (organisationValidations.cadetId) {
        validate(organisationValidations.cadetId, validateCadetOrganisation);
    }

    if (organisationValidations.uniformId) {
        validate(organisationValidations.uniformId, validateUniformOrganisation);
    }

    if (organisationValidations.uniformTypeId) {
        validate(organisationValidations.uniformTypeId, validateUniformTypeOrganisation);
    }

    if (organisationValidations.materialId) {
        validate(organisationValidations.materialId, validateMaterailOrganisation);
    }

    if (organisationValidations.materialGroupId) {
        validate(organisationValidations.materialGroupId, validateMaterialGroupOrganisation);
    }

    if (organisationValidations.uniformSizelistId && organisationValidations.uniformSizelistId !== null) {
        validate(organisationValidations.uniformSizelistId, validateUniformSizelistOrganisation);
    }

    if (organisationValidations.uniformSizeId) {
        validate(organisationValidations.uniformSizeId, validateUniformSizeOrganisation);
    }

    if (organisationValidations.deficiencytypeId) {
        validate(organisationValidations.deficiencytypeId, validateDeficiencytypeOrganisation);
    }
    if (organisationValidations.deficiencyId) {
        validate(organisationValidations.deficiencyId, validateDeficiencyOrganisation);
    }
    if (organisationValidations.inspectionId) {
        validate(organisationValidations.inspectionId, validateInspectionOrganisation);
    }
    if (organisationValidations.storageUnitId) {
        validate(organisationValidations.storageUnitId, validateStorageUnitOrganisation);
    }
    if (organisationValidations.resignationProcessId) {
        validate(organisationValidations.resignationProcessId, validateResignationProcessOrganisation);
    }
    if (organisationValidations.resignationProcessTemplateId) {
        validate(organisationValidations.resignationProcessTemplateId, validateResignationProcessTemplateOrganisation);
    }
    if (organisationValidations.twoFactorAppId) {
        validate(organisationValidations.twoFactorAppId, validateTwoFactorAppOrganisation);
    }
    return Promise.all(validationPromises);
}


/** For server actions with input: validates the caller (see validateCaller), the input and that all ids belong to the caller's organisation. */
export const genericSAValidator = async <T>(
    requiredRole: AuthRole,
    data: T,
    shema: z.ZodType<T> | ((user: IronSessionUser) => Promise<z.ZodType<T>>),
    organisationValidations?: OrganisationValidationDataType,
    options?: SAValidatorOptions,
): Promise<[IronSessionUser, T]> => {
    const user = await validateCaller(requiredRole, options);

    if (typeof shema === "function") {
        shema = await shema(user);
    }
    const zodResult = shema.safeParse(data);
    if (!zodResult.success) {
        throw zodResult.error;
    }

    if (organisationValidations) {
        await organisationValidator(organisationValidations, user.organisationId);
    }

    return [user, zodResult.data];
}

/** For server actions without input: validates the caller (see validateCaller). */
export const genericSANoDataValidator = async (requiredRole: AuthRole, options?: SAValidatorOptions): Promise<[IronSessionUser]> => {
    const user = await validateCaller(requiredRole, options);
    return [user];
}

/**
 * Validates the caller of a server action:
 * - an access token (iron-session) with user and session id exists, otherwise redirect to /login
 * - the DB session is still valid and the user active (#509): logout, logout-all, device removal and lockout
 *   take effect immediately instead of when the access token expires. Otherwise: INFO audit entry, the cookies are
 *   deleted and the user is redirected to /login (see redirectEndedSession)
 * - `changePasswordOnLogin` (read from the DB, not the cookie) blocks every action that does not opt in
 *   with `allowWhenPasswordChangeRequired`: throws PasswordChangeRequiredException
 * - the user has the required role, otherwise throws UnauthorizedException
 * - with `requireStepUp` the session has a valid step-up confirmation, otherwise throws StepUpRequiredException
 */
const validateCaller = async (requiredRole: AuthRole, options?: SAValidatorOptions): Promise<IronSessionUser> => {
    const { user, sessionId, deviceId } = await getIronSession();
    if (!user) {
        return redirect(`/${await getRequestLocale()}/login`);
    }

    const sessionState = sessionId ? await getSessionState(sessionId, user.id) : null;
    if (!sessionState) {
        const { logData } = await getClientInfo();
        await AuditLogs.logSecurityEntry({
            ...logData,
            action: "SESSION_VALIDATION",
            debugLevel: LogDebugLevel.INFO,
            userId: user.id,
            organisationId: user.organisationId,
            deviceId,
            success: false,
            details: `Request with a revoked session (sessionId: ${sessionId ?? "none"})`,
        });
        return redirectEndedSession();
    }

    if (sessionState.changePasswordOnLogin && !options?.allowWhenPasswordChangeRequired) {
        throw new PasswordChangeRequiredException();
    }
    if (user.role < requiredRole) {
        throw new UnauthorizedException(`user does not have required role ${requiredRole}`);
    }

    const { elevatedSessionTill } = sessionState;
    if (options?.requireStepUp && !(elevatedSessionTill && elevatedSessionTill > new Date())) {
        throw new StepUpRequiredException(await getStepUpMethod(user.id, user.organisationId));
    }

    return user;
}

/**
 * Sends the user of an ended session to the login page.
 *
 * A server action deletes the cookies itself. It must not redirect to /api/auth/end-session: Next.js fetches the target
 * of an action redirect on the server, so the browser would show that URL and never receive the deleted cookies.
 * While a Server Component renders, cookies are read-only: there the browser follows the redirect of the route.
 */
const redirectEndedSession = async (): Promise<never> => {
    const locale = await getRequestLocale();
    if (await clearStaleAuthCookies()) {
        return redirect(`/${locale}/login`);
    }
    return redirect(`/api/auth/end-session?locale=${locale}`);
}

/**
 * Locale for redirects. An action redirect needs the full path: the browser shows it unchanged, even if the proxy adds
 * the locale on the server. Requests without a locale (API routes) use the default.
 */
const getRequestLocale = async (): Promise<string> => {
    try {
        return await getCurrentLocale();
    } catch {
        return "de";
    }
}

/**
 * Loads the state of the DB session behind the access token. One indexed read, cached per request (React cache).
 * The organisation is not checked here: it comes from the sealed access token and a user never changes organisation.
 * @returns null if the session does not exist, was revoked, or the user is inactive or deleted
 */
const getSessionState = cache(async (sessionId: string, userId: string) => {
    const session = await prisma.session.findFirst({
        where: {
            id: sessionId,
            userId,
            valid: true,
            user: {
                active: true,
                recDelete: null,
            },
        },
        select: {
            elevatedSessionTill: true,
            user: { select: { changePasswordOnLogin: true } },
        },
    });
    return session
        ? { changePasswordOnLogin: session.user.changePasswordOnLogin, elevatedSessionTill: session.elevatedSessionTill }
        : null;
});

/**
 * 
 * @deprecated use genericSAValidator instead with a zod schema that only checks the typevalidation
 * @param requiredRole 
 * @param typeValidation 
 * @param organisationValidations 
 * @returns 
 */
export const genericSAValidatorV2 = async (
    requiredRole: AuthRole,
    typeValidation: boolean,
    organisationValidations: OrganisationValidationDataType,
): Promise<IronSessionUser> => {
    const [user] = await genericSANoDataValidator(requiredRole);

    if (!typeValidation) {
        throw new Error("Typevalidation failed");
    }

    await organisationValidator(organisationValidations, user.organisationId);

    return user;
}


export const validateUserOrganisation = async (id: string, organisationId: string) => prisma.user.findUniqueOrThrow({
    where: { id, organisationId }
});
export const validateCadetOrganisation = async (cadetId: string, organisationId: string) => prisma.cadet.findFirstOrThrow({
    where: {
        id: cadetId,
        organisationId,
        status: { not: 'DELETED' },
    }
});

const validateUniformTypeOrganisation = async (typeId: string, organisationId: string) => prisma.uniformType.findUniqueOrThrow({
    where: {
        id: typeId,
        organisationId,
        recdelete: null,
    }
});
export const validateUniformOrganisation = async (uniformId: string, organisationId: string) => prisma.uniform.findUniqueOrThrow({
    where: {
        id: uniformId,
        recdelete: null,
        type: {
            organisationId
        }
    }
});
const validateMaterialGroupOrganisation = async (materialGroupId: string, organisationId: string) =>
    prisma.materialGroup.findUniqueOrThrow({
        where: {
            id: materialGroupId,
            recdelete: null,
            organisationId,
        }
    });

const validateMaterailOrganisation = async (materialId: string, organisationId: string) => prisma.material.findUniqueOrThrow({
    where: {
        id: materialId,
        recdelete: null,
        materialGroup: {
            organisationId,
        }
    }
});

const validateUniformSizelistOrganisation = async (id: string, organisationId: string) =>
    prisma.uniformSizelist.findUniqueOrThrow({
        where: { id, organisationId }
    })

const validateUniformSizeOrganisation = async (id: string, organisationId: string) =>
    prisma.uniformSize.findUniqueOrThrow({
        where: { id, organisationId }
    });

const validateDeficiencytypeOrganisation = async (id: string, organisationId: string) =>
    prisma.deficiencyType.findUniqueOrThrow({
        where: {
            id, organisationId
        }
    });
const validateDeficiencyOrganisation = async (id: string, organisationId: string) =>
    prisma.deficiency.findUniqueOrThrow({
        where: {
            id,
            type: {
                organisationId
            }
        }
    });
const validateInspectionOrganisation = async (id: string, organisationId: string) =>
    prisma.inspection.findUniqueOrThrow({
        where: { id, organisationId }
    });

const validateStorageUnitOrganisation = async (id: string, organisationId: string) =>
    prisma.storageUnit.findUniqueOrThrow({
        where: { id, organisationId }
    });

export const validateResignationProcessOrganisation = async (id: string, organisationId: string) =>
    prisma.resignationProcess.findUniqueOrThrow({
        where: { id, organisationId }
    });

export const validateResignationProcessTemplateOrganisation = async (id: string, organisationId: string) =>
    prisma.resignationProcessTemplate.findUniqueOrThrow({
        where: { id, organisationId, deletedAt: null }
    });

/** The app belongs to a user of the organisation. Whose app it is has to be checked by the action. */
const validateTwoFactorAppOrganisation = async (id: string, organisationId: string) =>
    prisma.twoFactorApp.findUniqueOrThrow({
        where: { id, user: { organisationId } }
    });
