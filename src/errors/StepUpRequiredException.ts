import CustomException, { ExceptionType } from "./CustomException";

/** How the user has to confirm their identity: TOTP code with a verified app, otherwise the password */
export type StepUpMethod = "totp" | "password";

const DIGEST_PREFIX = "STEP_UP_REQUIRED;";

/**
 * Thrown by genericSAValidator when an action needs a recent confirmation of the user's identity (#824).
 *
 * In production Next.js replaces message and class of an error thrown in a server action, but keeps an existing
 * `digest`. The browser therefore recognises this error by its digest: see `getRequiredStepUpMethod`.
 */
export class StepUpRequiredException extends CustomException {
    readonly digest: string;
    constructor(method: StepUpMethod) {
        super("Step-up authentication required", ExceptionType.StepUpRequiredException);
        this.digest = `${DIGEST_PREFIX}${method}`;
    }
}

/**
 * Reads the step-up method from an error of a server action. Works on the server and in the browser.
 *
 * @param error - Anything that was thrown.
 * @returns The method the user has to confirm with, or `null` if the error is not a step-up request.
 */
export const getRequiredStepUpMethod = (error: unknown): StepUpMethod | null => {
    if (!error || typeof error !== "object" || !("digest" in error)) return null;
    switch (error.digest) {
        case `${DIGEST_PREFIX}totp`: return "totp";
        case `${DIGEST_PREFIX}password`: return "password";
        default: return null;
    }
};
