import { useModal } from "@/components/modals/modalProvider";
import { anonymizeCadet } from "@/dal";
import { CadetWithResignationProcess } from "@/types/resignationProcessTypes";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import FinishedResignations from "./FinishedResignations";

vi.mock("@/dal", () => ({
    anonymizeCadet: vi.fn(),
}));

const member = {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    fullname: "Marie Becker",
    resignedAt: new Date("2023-11-16T09:45:25.000Z"),
    resignationProcess: null,
    uniformIssued: [],
    materialIssued: [],
} as unknown as CadetWithResignationProcess;

describe("<FinishedResignations />", () => {
    const refresh = vi.fn();
    const { showMessageModal } = useModal();

    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(useRouter).mockReturnValue({ refresh } as never);
        vi.mocked(anonymizeCadet).mockResolvedValue(undefined);
    });

    it("shows a no-data row when there are no resigned members", () => {
        render(<FinishedResignations finishedExitProcesses={[]} />);

        expect(screen.getByTestId("div_noData")).toHaveTextContent("resignation.managementOverview.noDataFinished");
    });

    it("does not show the no-data row when there are resigned members", () => {
        render(<FinishedResignations finishedExitProcesses={[member]} />);

        expect(screen.getByText("Marie Becker")).toBeInTheDocument();
        expect(screen.queryByTestId("div_noData")).not.toBeInTheDocument();
    });

    const openDeleteModal = async () => {
        render(<FinishedResignations finishedExitProcesses={[member]} />);
        await userEvent.click(screen.getByRole("button", { name: "delete" }));

        expect(showMessageModal).toHaveBeenCalledTimes(1);
        const [header, message, options, type] = vi.mocked(showMessageModal).mock.calls[0];
        const deleteOption = options.find((option) => option.testId === "btn_delete")!;
        return { header, message, options, type, deleteOption };
    };

    it("asks for confirmation before deleting a member", async () => {
        const modalProps = await openDeleteModal();

        expect(modalProps.type).toBe("danger");
        expect(modalProps.header).toBe("resignation.managementOverview.delete.header");
        expect(modalProps.message).toBe("resignation.managementOverview.delete.message");
        expect(modalProps.options.map((option) => option.testId)).toEqual(["btn_cancel", "btn_delete"]);
        expect(modalProps.deleteOption.type).toBe("danger");
        expect(anonymizeCadet).not.toHaveBeenCalled();
    });

    it("anonymizes the member and refreshes the page when confirmed", async () => {
        const modalProps = await openDeleteModal();

        await modalProps.deleteOption.function();

        expect(anonymizeCadet).toHaveBeenCalledWith({ cadetId: member.id });
        await waitFor(() => expect(toast.success).toHaveBeenCalled());
        expect(refresh).toHaveBeenCalled();
    });

    it("shows an error toast when the anonymization fails", async () => {
        vi.mocked(anonymizeCadet).mockRejectedValue(new Error("Cadet is not RESIGNED"));
        vi.spyOn(console, "error").mockImplementation(() => {});
        const modalProps = await openDeleteModal();

        await modalProps.deleteOption.function();

        await waitFor(() => expect(toast.error).toHaveBeenCalledWith("resignation.managementOverview.delete.error"));
        expect(refresh).not.toHaveBeenCalled();
    });
});
