"use client";

import { getRequiredStepUpMethod, StepUpMethod } from "@/errors/StepUpRequiredException";
import { StepUpCancelledError } from "@/lib/stepUpCancelled";
import { createContext, ReactNode, useCallback, useContext, useState } from "react";
import { StepUpModal } from "./StepUpModal";

type WithStepUp = <T>(action: () => Promise<T>) => Promise<T>;
type PendingStepUp = {
    method: StepUpMethod;
    confirm: () => void;
    cancel: () => void;
};

const StepUpContext = createContext<WithStepUp | null>(null);

/**
 * Hook for calling sensitive server actions (`requireStepUp` in the generic SA validators, #824).
 *
 * @returns `withStepUp(action)`: runs the action. If the server asks for a confirmation, it shows the dialog and runs
 *   the action again afterwards. Rejects with `StepUpCancelledError` if the user cancels: `SAFormHandler` ignores it,
 *   other callers check it with `isStepUpCancelled` and show no error.
 */
export const useStepUp = (): WithStepUp => {
    const withStepUp = useContext(StepUpContext);
    if (!withStepUp) {
        throw new Error("useStepUp must be used within a StepUpProvider");
    }
    return withStepUp;
};

/** Provides `useStepUp` and renders its confirmation dialog. */
export const StepUpProvider = ({ children }: { children: ReactNode }) => {
    const [pending, setPending] = useState<PendingStepUp | null>(null);

    const withStepUp = useCallback(async <T,>(action: () => Promise<T>): Promise<T> => {
        for (;;) {
            try {
                return await action();
            } catch (error) {
                const method = getRequiredStepUpMethod(error);
                if (!method) throw error;

                await new Promise<void>((resolve, reject) => setPending({
                    method,
                    confirm: resolve,
                    cancel: () => reject(new StepUpCancelledError()),
                })).finally(() => setPending(null));
            }
        }
    }, []);

    return (
        <StepUpContext.Provider value={withStepUp}>
            {children}
            {pending && (
                <StepUpModal method={pending.method} onConfirmed={pending.confirm} onCancel={pending.cancel} />
            )}
        </StepUpContext.Provider>
    );
};
