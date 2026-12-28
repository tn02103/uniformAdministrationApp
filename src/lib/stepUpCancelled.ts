/** The user closed the step-up dialog (#824): the action was not executed, no error message is needed. */
export class StepUpCancelledError extends Error {
    constructor() {
        super("Step-up authentication cancelled");
        this.name = "StepUpCancelledError";
    }
}

/**
 * @param error - Anything that was thrown.
 * @returns `true` if the user cancelled the step-up dialog.
 */
export const isStepUpCancelled = (error: unknown): boolean => error instanceof StepUpCancelledError;
