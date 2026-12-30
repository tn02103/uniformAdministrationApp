import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FormProvider, useForm } from "react-hook-form";
import { RadioGroupFormField } from "./RadioGroupFormField";

const options = [
    { value: "a", label: "Option A", description: "Description A" },
    { value: "b", label: "Option B" },
];

function TestWrapper({ defaultValue = "a", disabled = false }: { defaultValue?: string; disabled?: boolean }) {
    const form = useForm({ defaultValues: { testField: defaultValue } });
    return (
        <FormProvider {...form}>
            <RadioGroupFormField name="testField" label="Group Label" options={options} disabled={disabled} formName="test-form" />
            <span data-testid="value">{form.watch("testField")}</span>
        </FormProvider>
    );
}

describe("<RadioGroupFormField />", () => {
    it("renders a labelled group with one radio per option", () => {
        render(<TestWrapper />);
        expect(screen.getByRole("group", { name: "Group Label" })).toBeInTheDocument();
        expect(screen.getAllByRole("radio")).toHaveLength(2);
    });

    it("checks the option matching the current value", () => {
        render(<TestWrapper defaultValue="b" />);
        expect(screen.getByRole("radio", { name: "Option B" })).toBeChecked();
        expect(screen.getByRole("radio", { name: "Option A" })).not.toBeChecked();
    });

    it("links the option description via aria-describedby", () => {
        render(<TestWrapper />);
        expect(screen.getByRole("radio", { name: "Option A" })).toHaveAccessibleDescription("Description A");
    });

    it("updates the form value when another option is selected", async () => {
        const user = userEvent.setup();
        render(<TestWrapper />);
        await user.click(screen.getByRole("radio", { name: "Option B" }));
        expect(screen.getByRole("radio", { name: "Option B" })).toBeChecked();
        expect(screen.getByTestId("value")).toHaveTextContent("b");
    });

    it("does not change the value when disabled", async () => {
        const user = userEvent.setup({ pointerEventsCheck: 0 });
        render(<TestWrapper disabled />);
        await user.click(screen.getByRole("radio", { name: "Option B" }));
        expect(screen.getByRole("radio", { name: "Option A" })).toBeChecked();
    });
});
