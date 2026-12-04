import { CadetWithNonNullResignationProcess } from "@/types/resignationProcessTypes";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import ActiveResignationProcesses from "./ActiveResignationProcesses";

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
    uniformIssued: [],
    materialIssued: [],
    resignationProcess: {
        id: "process-1",
        createdAt: new Date("2023-11-16T09:45:25.000Z"),
        updatedAt: new Date("2023-11-16T09:45:25.000Z"),
        finishedAt: null,
        inspectorComment: null,
        checklistItems: [],
        template: { id: "tpl-1", name: "Standard" },
    },
} as unknown as CadetWithNonNullResignationProcess;

const memberWithOpenTasks = {
    ...member,
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    fullname: "Sven Keller",
    uniformIssued: [{ uniform: { id: "uniform-1", number: 1100, type: { name: "Cap" } } }],
    materialIssued: [],
    resignationProcess: {
        ...member.resignationProcess,
        id: "process-2",
        checklistItems: [
            { id: "item-1", label: "Return trousers", sortOrder: 0, completedAt: new Date(), completedByUser: "mana" },
            { id: "item-2", label: "Return jacket", sortOrder: 1, completedAt: null, completedByUser: null },
        ],
        template: { id: "tpl-2", name: "Short" },
    },
} as unknown as CadetWithNonNullResignationProcess;

describe("<ActiveResignationProcesses />", () => {
    const user = userEvent.setup();

    beforeEach(() => {
        vi.mocked(useRouter).mockReturnValue({ refresh: vi.fn() } as never);
    });

    it("shows a no-data row when there are no active processes", () => {
        render(<ActiveResignationProcesses membersWithActiveProcess={[]} />);

        expect(screen.getByTestId("div_noData")).toHaveTextContent("resignation.managementOverview.noDataActive");
    });

    it("does not show the no-data row when there are active processes", () => {
        render(<ActiveResignationProcesses membersWithActiveProcess={[member]} />);

        expect(screen.getByText("Marie Becker")).toBeInTheDocument();
        expect(screen.queryByTestId("div_noData")).not.toBeInTheDocument();
    });

    it("shows start date, completed todos, returned state and template of each process", () => {
        render(<ActiveResignationProcesses membersWithActiveProcess={[member, memberWithOpenTasks]} />);

        const row = screen.getByRole("row", { name: /Sven Keller/ });
        const cells = within(row).getAllByRole("cell");
        expect(cells[0]).toHaveTextContent("16.11.2023");
        expect(cells[1]).toHaveTextContent("Sven Keller");
        expect(cells[2]).toHaveTextContent("1 / 2");
        // uniform still issued (no) / material returned (yes)
        expect(cells[3]).toHaveTextContent("common.no / common.yes");
        expect(cells[4]).toHaveTextContent("Short");

        const completeRow = screen.getByRole("row", { name: /Marie Becker/ });
        expect(within(completeRow).getAllByRole("cell")[3]).toHaveTextContent("common.yes / common.yes");
    });

    it("opens the editable offcanvas of the selected member and closes it again", async () => {
        render(<ActiveResignationProcesses membersWithActiveProcess={[member, memberWithOpenTasks]} />);
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

        const row = screen.getByRole("row", { name: /Sven Keller/ });
        await user.click(within(row).getByRole("button", { name: "open" }));

        const dialog = await screen.findByRole("dialog");
        expect(within(dialog).getByText("resignation.managementOverview.offcanvas.header")).toBeInTheDocument();
        expect(within(dialog).getByText("Short")).toBeInTheDocument();
        expect(within(dialog).getByRole("button", { name: "resignation.managementOverview.offcanvas.completeProcess" })).toBeInTheDocument();

        await user.click(within(dialog).getByRole("button", { name: "Close" }));
        expect(screen.queryByText("resignation.managementOverview.offcanvas.completeProcess")).not.toBeInTheDocument();
    });
});
