import { returnMaterial } from "@/actions/controllers/CadetMaterialController";
import { useModal } from "@/components/modals/modalProvider";
import { cancelResignationProcess, completeResignationChecklistItem, completeResignationProcess } from "@/dal/cadet/resignation/process";
import { returnUniformItem } from "@/dal/uniform/item/_index";
import { CadetWithNonNullResignationProcess } from "@/types/resignationProcessTypes";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { vi } from "vitest";
import ResignationProcessOffcanvas from "./ResignationProcessOffcanvas";

vi.mock("@/dal/cadet/resignation/process", () => ({
    cancelResignationProcess: vi.fn(),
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
        vi.mocked(cancelResignationProcess).mockResolvedValue(undefined);
        vi.mocked(returnUniformItem).mockResolvedValue(undefined as never);
        vi.mocked(returnMaterial).mockResolvedValue(undefined as never);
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

    it("shows the process as in progress with the completed todo count and the comment fallback", () => {
        render(<ResignationProcessOffcanvas member={member} onClose={vi.fn()} />);

        expect(screen.getByText("resignation.managementOverview.offcanvas.processDetails.inProgress")).toBeInTheDocument();
        expect(screen.getByText("1 / 2")).toBeInTheDocument();
        expect(screen.getByText("--")).toBeInTheDocument();
        expect(screen.queryByText("resignation.managementOverview.offcanvas.processDetails.finishedAt")).not.toBeInTheDocument();
        expect(screen.getByText("resignation.managementOverview.offcanvas.missingReturns.uniformComplete")).toBeInTheDocument();
        expect(screen.getByText("resignation.managementOverview.offcanvas.missingReturns.materialComplete")).toBeInTheDocument();
    });

    it("shows a finished process as completed with its finish date and comment", () => {
        const finishedMember = {
            ...member,
            resignationProcess: {
                ...member.resignationProcess,
                finishedAt: new Date("2026-01-03T10:00:00.000Z"),
                inspectorComment: "ID card missing",
            },
        } as CadetWithNonNullResignationProcess;
        render(<ResignationProcessOffcanvas member={finishedMember} onClose={vi.fn()} editable={false} />);

        expect(screen.getByText("resignation.managementOverview.offcanvas.processDetails.completed")).toBeInTheDocument();
        expect(screen.getByText("resignation.managementOverview.offcanvas.processDetails.finishedAt")).toBeInTheDocument();
        expect(screen.getByText("ID card missing")).toBeInTheDocument();
    });

    it("shows an error toast and keeps the offcanvas open when completing the process fails", async () => {
        vi.mocked(completeResignationProcess).mockRejectedValue(new Error("Cadet is not RESIGNING"));
        const onClose = vi.fn();
        render(<ResignationProcessOffcanvas member={member} onClose={onClose} />);

        await user.click(screen.getByRole("button", { name: /completeProcess/i }));

        await waitFor(() => expect(toast.error).toHaveBeenCalledWith("resignation.managementOverview.offcanvas.errors.completeProcess"));
        expect(onClose).not.toHaveBeenCalled();
        expect(refresh).not.toHaveBeenCalled();
    });

    describe("cancel process", () => {
        const base = "resignation.managementOverview.offcanvas";
        const simpleWarningModal = vi.fn<ReturnType<typeof useModal>["simpleWarningModal"]>();

        beforeEach(() => {
            vi.mocked(useModal).mockReturnValue({ simpleWarningModal } as unknown as ReturnType<typeof useModal>);
        });

        const openConfirmation = async (onClose = vi.fn()) => {
            render(<ResignationProcessOffcanvas member={member} onClose={onClose} />);
            await user.click(screen.getByRole("button", { name: `${base}.cancelProcess.button` }));
            return simpleWarningModal.mock.calls[0][0];
        };

        it("asks for confirmation and explains the consequences before cancelling", async () => {
            const props = await openConfirmation();

            expect(cancelResignationProcess).not.toHaveBeenCalled();
            render(<>{props.message}</>);
            expect(screen.getByText(`${base}.cancelProcess.processDeleted`)).toBeInTheDocument();
            expect(screen.getByText(`${base}.cancelProcess.returnsKept`)).toBeInTheDocument();
            expect(screen.getByText(`${base}.cancelProcess.deficienciesKept`)).toBeInTheDocument();
        });

        it("cancels the process after the confirmation and closes the offcanvas", async () => {
            const onClose = vi.fn();
            const props = await openConfirmation(onClose);

            await props.primaryFunction();

            expect(cancelResignationProcess).toHaveBeenCalledWith({ resignationProcessId: "process-1" });
            expect(toast.success).toHaveBeenCalled();
            expect(onClose).toHaveBeenCalled();
            expect(refresh).toHaveBeenCalled();
        });

        it("shows an error toast and keeps the offcanvas open when cancelling fails", async () => {
            vi.mocked(cancelResignationProcess).mockRejectedValue(new Error("failed"));
            const onClose = vi.fn();
            const props = await openConfirmation(onClose);

            await props.primaryFunction();

            expect(toast.error).toHaveBeenCalledWith(`${base}.errors.cancelProcess`);
            expect(onClose).not.toHaveBeenCalled();
            expect(refresh).not.toHaveBeenCalled();
        });

        it("is not offered when not editable", () => {
            render(<ResignationProcessOffcanvas member={member} onClose={vi.fn()} editable={false} />);

            expect(screen.queryByRole("button", { name: `${base}.cancelProcess.button` })).not.toBeInTheDocument();
        });
    });

    describe("with equipment that is not returned yet", () => {
        const memberWithEquipment = {
            ...member,
            uniformIssued: [{ uniform: { id: "uniform-1", number: 1100, type: { name: "Cap" } } }],
            materialIssued: [{ material: { id: "material-1", typename: "Shirt", materialGroup: { description: "Shirts" } } }],
        } as unknown as CadetWithNonNullResignationProcess;

        it("lists the missing uniform items and materials", () => {
            render(<ResignationProcessOffcanvas member={memberWithEquipment} onClose={vi.fn()} />);

            expect(screen.getByText("Cap-1100")).toBeInTheDocument();
            expect(screen.getByText("Shirts - Shirt")).toBeInTheDocument();
            expect(screen.getAllByText("common.no")).toHaveLength(2);
        });

        it("withdraws a uniform item of the member and refreshes the page", async () => {
            render(<ResignationProcessOffcanvas member={memberWithEquipment} onClose={vi.fn()} />);

            await user.click(screen.getAllByRole("button", { name: "withdraw item" })[0]);

            expect(returnUniformItem).toHaveBeenCalledWith({ uniformId: "uniform-1", cadetId: "cadet-1" });
            await waitFor(() => expect(refresh).toHaveBeenCalled());
        });

        it("withdraws a material of the member and refreshes the page", async () => {
            render(<ResignationProcessOffcanvas member={memberWithEquipment} onClose={vi.fn()} />);

            await user.click(screen.getAllByRole("button", { name: "withdraw item" })[1]);

            expect(returnMaterial).toHaveBeenCalledWith("cadet-1", "material-1");
            await waitFor(() => expect(refresh).toHaveBeenCalled());
        });

        it("shows error toasts when withdrawing fails", async () => {
            vi.mocked(returnUniformItem).mockRejectedValue(new Error("failed"));
            vi.mocked(returnMaterial).mockRejectedValue(new Error("failed"));
            render(<ResignationProcessOffcanvas member={memberWithEquipment} onClose={vi.fn()} />);

            const [withdrawUniform, withdrawMaterial] = screen.getAllByRole("button", { name: "withdraw item" });
            await user.click(withdrawUniform);
            await user.click(withdrawMaterial);

            await waitFor(() => expect(toast.error).toHaveBeenCalledWith("resignation.managementOverview.offcanvas.errors.withdrawUniform"));
            await waitFor(() => expect(toast.error).toHaveBeenCalledWith("resignation.managementOverview.offcanvas.errors.withdrawMaterial"));
            expect(refresh).not.toHaveBeenCalled();
        });

        it("hides the withdraw buttons when not editable", () => {
            render(<ResignationProcessOffcanvas member={memberWithEquipment} onClose={vi.fn()} editable={false} />);

            expect(screen.getByText("Cap-1100")).toBeInTheDocument();
            expect(screen.queryByRole("button", { name: "withdraw item" })).not.toBeInTheDocument();
        });
    });
});
