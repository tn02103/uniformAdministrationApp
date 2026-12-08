import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useFormContext } from "react-hook-form";
import { Form } from "../Form";
import { FormConditional } from "./FormConditional";

type FormValues = { mode: string };

const ModeSelect = () => {
    const { register } = useFormContext<FormValues>();
    return (
        <select aria-label="mode" {...register("mode")}>
            <option value="MANUAL">MANUAL</option>
            <option value="AFTER_DAYS">AFTER_DAYS</option>
        </select>
    );
};

const renderForm = (defaultMode: string) =>
    render(
        <Form<FormValues> onSubmit={vi.fn()} defaultValues={{ mode: defaultMode }}>
            <ModeSelect />
            <FormConditional<FormValues, "mode"> name="mode" condition={(value) => value === "AFTER_DAYS"}>
                <span>days input</span>
            </FormConditional>
        </Form>
    );

describe("<FormConditional />", () => {
    const user = userEvent.setup();

    it("renders the children when the condition is met by the default value", () => {
        renderForm("AFTER_DAYS");
        expect(screen.getByText("days input")).toBeInTheDocument();
    });

    it("does not render the children when the condition is not met", () => {
        renderForm("MANUAL");
        expect(screen.queryByText("days input")).not.toBeInTheDocument();
    });

    it("shows and hides the children when the watched value changes", async () => {
        renderForm("MANUAL");

        await user.selectOptions(screen.getByRole("combobox", { name: "mode" }), "AFTER_DAYS");
        expect(screen.getByText("days input")).toBeInTheDocument();

        await user.selectOptions(screen.getByRole("combobox", { name: "mode" }), "MANUAL");
        expect(screen.queryByText("days input")).not.toBeInTheDocument();
    });
});
