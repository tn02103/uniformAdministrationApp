import { completeResignationChecklistItem, completeResignationProcess } from "@/dal/cadet/resignation/process";
import { CadetWithNonNullResignationProcess } from "@/types/resignationProcessTypes";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { vi } from "vitest";
import ResignationProcessOffcanvas from "./ResignationProcessOffcanvas";

vi.mock("@/dal/cadet/resignation/process", () => ({
    completeResignationChecklistItem: vi.fn(),
    completeResignationProcess: vi.fn(),
}));
vi.mock("@/dal/uniform/item/_index", () => ({
    returnUniformItem: vi.fn(),
}));
vi.mock("@/actions/controllers/CadetMaterialController", () => ({
    returnMaterial: vi.fn(),
}));

const member = {
    id: "cadet-1",
    fullname: "Max Mustermann",
    status: "RESIGNING",
    resignedAt: new Date("2026-01-01T10:00:00.000Z"),
    deletedAt: null,
    uniformIssued: [],
    materialIssued: [],
    resignationProcess: {
        id: "process-1",
        createdAt: new Date("2026-01-01T10:00:00.000Z"),
        updatedAt: new Date("2026-01-02T10:00:00.000Z"),
        finishedAt: null,
        inspectorComment: null,
        template: { id: "tpl-1", name: "Standard" },
        checklistItems: [
            { id: "item-1", label: "Return trousers", sortOrder: 0, completedAt: null, completedByUser: null },
            { id: "item-2", label: "Return jacket", sortOrder: 1, completedAt: new Date("2026-01-02T10:00:00.000Z"), completedByUser: "mana" },
        ],
    },
} as CadetWithNonNullResignationProcess;

describe("<ResignationProcessOffcanvas />", () => {
    const user = userEvent.setup();
    const refresh = vi.fn();

    beforeEach(() => {
        vi.mocked(useRouter).mockReturnValue({ refresh } as unknown as ReturnType<typeof useRouter>);
        vi.mocked(completeResignationChecklistItem).mockResolvedValue(undefined);
        vi.mocked(completeResignationProcess).mockResolvedValue(undefined);
    });

    afterEach(() => vi.clearAllMocks());

    it("shows the template name and the process's own checklist labels", () => {
        render(<ResignationProcessOffcanvas member={member} onClose={vi.fn()} />);

        expect(screen.getByText("Standard")).toBeInTheDocument();
        expect(screen.getByText("Return trousers")).toBeInTheDocument();
        expect(screen.getByText("Return jacket")).toBeInTheDocument();
        expect(screen.getByText(/1 \/ 2/)).toBeInTheDocument();
    });

    it("completes a checklist item by the id of the process item", async () => {
        render(<ResignationProcessOffcanvas member={member} onClose={vi.fn()} />);

        await user.click(screen.getByRole("button", { name: "Return trousers" }));

        expect(completeResignationChecklistItem).toHaveBeenCalledWith({
            resignationProcessId: "process-1",
            checklistItemId: "item-1",
            completed: true,
        });
        expect(refresh).toHaveBeenCalled();
    });

    it("uncompletes a completed checklist item", async () => {
        render(<ResignationProcessOffcanvas member={member} onClose={vi.fn()} />);

        await user.click(screen.getByRole("button", { name: "Return jacket" }));

        expect(completeResignationChecklistItem).toHaveBeenCalledWith({
            resignationProcessId: "process-1",
            checklistItemId: "item-2",
            completed: false,
        });
    });

    it("shows an error toast when completing a checklist item fails", async () => {
        vi.mocked(completeResignationChecklistItem).mockRejectedValue(new Error("failed"));
        render(<ResignationProcessOffcanvas member={member} onClose={vi.fn()} />);

        await user.click(screen.getByRole("button", { name: "Return trousers" }));

        expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/errors\.toggleTask/));
    });

    it("disables the checklist items when not editable", () => {
        render(<ResignationProcessOffcanvas member={member} onClose={vi.fn()} editable={false} />);

        expect(screen.getByRole("button", { name: "Return trousers" })).toBeDisabled();
        expect(screen.getByRole("button", { name: "Return jacket" })).toBeDisabled();
        expect(screen.queryByRole("button", { name: /completeProcess/i })).not.toBeInTheDocument();
    });

    it("completes the process and closes the offcanvas", async () => {
        const onClose = vi.fn();
        render(<ResignationProcessOffcanvas member={member} onClose={onClose} />);

        await user.click(screen.getByRole("button", { name: /completeProcess/i }));

        expect(completeResignationProcess).toHaveBeenCalledWith({ resignationProcessId: "process-1" });
        expect(onClose).toHaveBeenCalled();
    });

    it("renders the checklist items in the given order", () => {
        render(<ResignationProcessOffcanvas member={member} onClose={vi.fn()} />);

        const itemButtons = screen.getAllByRole("button", { name: /^Return / });
        expect(itemButtons.map((button) => button.getAttribute("aria-label"))).toEqual(["Return trousers", "Return jacket"]);
    });
});
