import { zodResolver } from "@hookform/resolvers/zod";
import { createContext, useContext, useMemo } from "react";
import { FieldErrors, FieldValues, FormProvider, useForm, UseFormProps, UseFormReturn } from "react-hook-form";
import { ZodType } from "zod";

type FormContextType = {
    disabled: boolean;
    plaintext: boolean;
    formName: string;
}

export const FormContext = createContext<FormContextType | null>(null);
export const useFormContext = () => useContext(FormContext);

type FormProps<TFieldValue extends FieldValues> = {
    onSubmit: (data: TFieldValue, form: UseFormReturn<TFieldValue>) => void;
    formReturn?: UseFormReturn<TFieldValue>;
    onSubmitError?: (errors: FieldErrors<TFieldValue>, form: UseFormReturn<TFieldValue>) => void;
    children: React.ReactNode;
    disabled?: boolean;
    plaintext?: boolean;
    formName?: string;
    zodSchema?: ZodType;
    "aria-label"?: string;
} & UseFormProps<TFieldValue>;

export const Form = <TFieldValue extends FieldValues>({
    onSubmit,
    onSubmitError,
    formReturn,
    disabled = false,
    plaintext = false,
    formName = 'unnamedForm',
    mode = 'onTouched',
    reValidateMode = 'onChange',
    "aria-label": ariaLabel,
    children,
    ...props
}: FormProps<TFieldValue>) => {
    const internalForm = useForm<TFieldValue>({
        mode,
        reValidateMode,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        resolver: props.zodSchema ? zodResolver(props.zodSchema as any) : undefined,
        ...props,
    });
    const form = formReturn ?? internalForm;

    const formContextValue = useMemo(() => ({
        disabled,
        plaintext,
        formName,
    }), [disabled, plaintext, formName]);
    
    return (
        <form
            noValidate
            name={formName}
            aria-label={ariaLabel}
            autoComplete="off"
            onSubmit={form.handleSubmit(
                (d) => onSubmit(d, form),
                onSubmitError ? (e) => onSubmitError?.(e, form) : undefined
            )}
            className="form"
        >
            <FormContext.Provider value={formContextValue}>
                <FormProvider {...form}>
                    {children}
                </FormProvider>
            </FormContext.Provider>
        </form>
    );
};
