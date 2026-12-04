import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useFormContext } from "react-hook-form";
import { z } from "zod";
import { Form } from "./Form";

type FormValues = { name: string };

const NameInput = () => {
    const { register } = useFormContext<FormValues>();
    return <input aria-label="name" {...register("name")} />;
};

describe("<Form />", () => {
    const user = userEvent.setup();

    it("renders a named form with the given aria-label", () => {
        render(
            <Form<FormValues> onSubmit={vi.fn()} formName="templateForm" aria-label="Template form">
                <NameInput />
            </Form>
        );

        const form = screen.getByRole("form", { name: "Template form" });
        expect(form).toHaveAttribute("name", "templateForm");
    });

    it("passes the data and the form instance to onSubmit", async () => {
        const onSubmit = vi.fn();
        render(
            <Form<FormValues> onSubmit={onSubmit} defaultValues={{ name: "" }} aria-label="form">
                <NameInput />
                <button type="submit">submit</button>
            </Form>
        );

        await user.type(screen.getByRole("textbox", { name: "name" }), "Standard");
        await user.click(screen.getByRole("button", { name: "submit" }));

        await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
        const [data, form] = onSubmit.mock.calls[0];
        expect(data).toEqual({ name: "Standard" });
        expect(form.reset).toBeInstanceOf(Function);
        expect(form.getValues()).toEqual({ name: "Standard" });
    });

    it("passes the validation errors and the form instance to onSubmitError", async () => {
        const onSubmit = vi.fn();
        const onSubmitError = vi.fn();
        render(
            <Form<FormValues>
                onSubmit={onSubmit}
                onSubmitError={onSubmitError}
                zodSchema={z.object({ name: z.string().min(1, "required") })}
                defaultValues={{ name: "" }}
                aria-label="form"
            >
                <NameInput />
                <button type="submit">submit</button>
            </Form>
        );

        await user.click(screen.getByRole("button", { name: "submit" }));

        await waitFor(() => expect(onSubmitError).toHaveBeenCalledTimes(1));
        const [errors, form] = onSubmitError.mock.calls[0];
        expect(errors.name.message).toBe("required");
        expect(form.setValue).toBeInstanceOf(Function);
        expect(onSubmit).not.toHaveBeenCalled();
    });
});
