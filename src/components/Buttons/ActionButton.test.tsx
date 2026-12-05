import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ActionButton } from "./ActionButton";

describe("<ActionButton />", () => {
    const user = userEvent.setup();

    it.each([
        ["withdraw", "btn_withdraw", "withdraw item", "btn-outline-danger"],
        ["open", "btn_open", "open", "btn-outline-secondary"],
        ["delete", "btn_delete", "delete", "btn-outline-danger"],
    ] as const)("renders the %s variant with its test id, label and style", (variantKey, testId, label, variantClass) => {
        render(<ActionButton variantKey={variantKey} />);

        const button = screen.getByRole("button", { name: label });
        expect(button).toHaveAttribute("data-testid", testId);
        expect(button).toHaveClass(variantClass);
        expect(button).toHaveAttribute("type", "button");
    });

    it("uses a custom test id, title and button class", () => {
        render(<ActionButton variantKey="withdraw" testId="btn_custom" title="Return" buttonClass="text-danger" />);

        const button = screen.getByTestId("btn_custom");
        expect(button).toHaveAttribute("title", "Return");
        expect(button).toHaveClass("text-danger");
    });

    it("calls onClick when clicked", async () => {
        const onClick = vi.fn();
        render(<ActionButton variantKey="withdraw" onClick={onClick} />);

        await user.click(screen.getByRole("button", { name: "withdraw item" }));
        expect(onClick).toHaveBeenCalledTimes(1);
    });

    it("does not call onClick when disabled", async () => {
        const onClick = vi.fn();
        render(<ActionButton variantKey="withdraw" onClick={onClick} disabled />);

        await user.click(screen.getByRole("button", { name: "withdraw item" }));
        expect(onClick).not.toHaveBeenCalled();
    });

    it("throws for an unknown variant", () => {
        vi.spyOn(console, "error").mockImplementation(() => { });
        expect(() => render(<ActionButton variantKey={"unknown" as never} />)).toThrow("Variant unknown not found");
    });
});
