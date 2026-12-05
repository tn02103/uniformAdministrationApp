import { useModal } from "@/components/modals/modalProvider";
import { anonymizeCadet } from "@/dal";
import { CadetWithResignationProcess } from "@/types/resignationProcessTypes";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import dayjs from "@/lib/dayjs";
import FinishedResignations from "./FinishedResignations";

vi.mock("@/dal", () => ({
    anonymizeCadet: vi.fn(),
}));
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
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    fullname: "Marie Becker",
    resignedAt: new Date("2023-11-16T09:45:25.000Z"),
    resignationProcess: null,
    uniformIssued: [],
    materialIssued: [],
} as unknown as CadetWithResignationProcess;

const memberWithProcess = {
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    fullname: "Sven Keller",
    // start of the process, the exit date is the finish date of the process
    resignedAt: new Date("2023-08-11T09:45:00.000Z"),
    uniformIssued: [],
    materialIssued: [{ material: { id: "material-1", typename: "Shirt", materialGroup: { description: "Shirts" } } }],
    resignationProcess: {
        id: "process-1",
        createdAt: new Date("2023-08-11T09:45:00.000Z"),
        updatedAt: new Date("2023-11-20T10:30:00.000Z"),
        finishedAt: new Date("2023-11-20T10:30:00.000Z"),
        inspectorComment: null,
        template: { id: "tpl-1", name: "Standard" },
        checklistItems: [
            { id: "item-1", label: "Return trousers", sortOrder: 0, completedAt: new Date("2023-11-20T10:00:00.000Z"), completedByUser: "mana" },
            { id: "item-2", label: "Return jacket", sortOrder: 1, completedAt: null, completedByUser: null },
        ],
    },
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

    it("shows the process finish date as exit date, or resignedAt for direct resignations", () => {
        render(<FinishedResignations finishedExitProcesses={[memberWithProcess, member]} />);

        const processCells = within(screen.getByRole("row", { name: /Sven Keller/ })).getAllByRole("cell");
        expect(processCells[1]).toHaveTextContent(dayjs(memberWithProcess.resignationProcess!.finishedAt).format("DD.MM.YYYY HH:mm"));
        expect(processCells[2]).toHaveTextContent("common.yes");
        expect(processCells[3]).toHaveTextContent("11.08.2023");
        expect(processCells[4]).toHaveTextContent("1 / 2");
        expect(processCells[5]).toHaveTextContent("common.yes / common.no");
        expect(processCells[6]).toHaveTextContent("Standard");

        const directCells = within(screen.getByRole("row", { name: /Marie Becker/ })).getAllByRole("cell");
        expect(directCells[1]).toHaveTextContent(dayjs(member.resignedAt).format("DD.MM.YYYY HH:mm"));
        expect(directCells[2]).toHaveTextContent("common.no");
        expect(directCells[4]).toHaveTextContent("");
    });

    it("shows the expected anonymization date, counted from the exit date, when a waiting period is given", () => {
        render(<FinishedResignations finishedExitProcesses={[memberWithProcess, member]} anonymizationDelayDays={30} />);

        expect(screen.getByRole("columnheader", { name: "resignation.managementOverview.tableheaders.expectedAnonymization" })).toBeInTheDocument();
        const processCells = within(screen.getByRole("row", { name: /Sven Keller/ })).getAllByRole("cell");
        expect(processCells[7]).toHaveTextContent(dayjs(memberWithProcess.resignationProcess!.finishedAt).add(30, "day").format("DD.MM.YYYY"));
        const directCells = within(screen.getByRole("row", { name: /Marie Becker/ })).getAllByRole("cell");
        expect(directCells[7]).toHaveTextContent(dayjs(member.resignedAt).add(30, "day").format("DD.MM.YYYY"));
    });

    it("hides the expected anonymization date without a waiting period", () => {
        render(<FinishedResignations finishedExitProcesses={[member]} anonymizationDelayDays={null} />);

        expect(screen.queryByRole("columnheader", { name: "resignation.managementOverview.tableheaders.expectedAnonymization" })).not.toBeInTheDocument();
    });

    it("only offers the open action for members with a resignation process", () => {
        render(<FinishedResignations finishedExitProcesses={[memberWithProcess, member]} />);

        expect(within(screen.getByRole("row", { name: /Sven Keller/ })).getByRole("button", { name: "open" })).toBeInTheDocument();
        expect(within(screen.getByRole("row", { name: /Marie Becker/ })).queryByRole("button", { name: "open" })).not.toBeInTheDocument();
        expect(within(screen.getByRole("row", { name: /Marie Becker/ })).getByRole("button", { name: "delete" })).toBeInTheDocument();
    });

    it("opens the process of a resigned member read-only", async () => {
        render(<FinishedResignations finishedExitProcesses={[memberWithProcess, member]} />);

        await userEvent.click(within(screen.getByRole("row", { name: /Sven Keller/ })).getByRole("button", { name: "open" }));

        const dialog = await screen.findByRole("dialog");
        expect(within(dialog).getByRole("button", { name: "Return trousers" })).toBeDisabled();
        expect(within(dialog).queryByRole("button", { name: /completeProcess/ })).not.toBeInTheDocument();
        expect(within(dialog).queryByRole("button", { name: "withdraw item" })).not.toBeInTheDocument();
    });
});
