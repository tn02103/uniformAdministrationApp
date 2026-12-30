import { FieldValues, Path, useController } from "react-hook-form";
import ErrorMessage from "../errorMessage";
import { useFormContext } from "./Form";

export type RadioGroupOption = {
    value: string;
    label: string;
    /** Optional help text rendered below the option label. */
    description?: string;
};

export type RadioGroupFormFieldProps<FormType extends FieldValues> = {
    /** Legend of the radio group, used as its accessible name. */
    label: string;
    name: Path<FormType>;
    options: RadioGroupOption[];
    formName?: string;
    disabled?: boolean;
    className?: string;
};

/**
 * A group of radio buttons bound to a single form value.
 * Integrates with react-hook-form via FormContext and renders the field's error message.
 */
export const RadioGroupFormField = <FormType extends FieldValues>({
    label,
    name,
    options,
    formName: formNameProp,
    disabled: disabledProp,
    className,
}: RadioGroupFormFieldProps<FormType>) => {
    const { field, fieldState } = useController({ name });

    const formContext = useFormContext();
    const disabled = formContext?.disabled || disabledProp;
    const formName = formContext?.formName || formNameProp || "unnamedForm";
    const errorId = `${formName}_err_${name}`;

    return (
        <fieldset
            className={`mb-2 ${className ?? ""}`}
            disabled={disabled}
            aria-describedby={fieldState.error ? errorId : undefined}
        >
            <legend className="fs-6 fw-bold">{label}</legend>
            {options.map((option) => {
                const inputId = `${formName}_radio-${name}-${option.value}`;
                const descriptionId = option.description ? `${inputId}-description` : undefined;
                return (
                    <div key={option.value} className="form-check mb-2">
                        <input
                            id={inputId}
                            type="radio"
                            className="form-check-input"
                            name={field.name}
                            value={option.value}
                            checked={field.value === option.value}
                            onChange={() => field.onChange(option.value)}
                            onBlur={field.onBlur}
                            ref={field.ref}
                            aria-describedby={descriptionId}
                        />
                        <label htmlFor={inputId} className="form-check-label">
                            {option.label}
                        </label>
                        {option.description && (
                            <div id={descriptionId} className="form-text mt-0">
                                {option.description}
                            </div>
                        )}
                    </div>
                );
            })}
            <ErrorMessage
                error={fieldState.error?.message}
                testId={`err_${name}`}
                id={errorId}
                ariaLabel={`error message ${name}`}
            />
        </fieldset>
    );
};
