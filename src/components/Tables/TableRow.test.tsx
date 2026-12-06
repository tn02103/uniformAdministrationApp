import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TableRow } from "./TableRow";
import { TableRowActions } from "./TableTypes";

type Row = { id: string; name: string; hasProcess: boolean };

const row: Row = { id: "row-1", name: "Marie", hasProcess: false };
const columns = [{ key: "name" as const, label: "Name" }];

const renderRow = (rowActions: TableRowActions<Row>, data: Row = row) =>
    render(
        <table>
            <tbody>
                <TableRow<Row> row={data} columns={columns} rowActions={rowActions} getRowId={(r) => r.id} mobileActionBreakpoint="lg" />
            </tbody>
        </table>
    );

describe("<TableRow />", () => {
    const user = userEvent.setup();

    it("renders one cell per column and one for the actions", () => {
        renderRow([{ actionKey: "open", label: "Open", onClick: vi.fn() }]);

        const cells = screen.getAllByRole("cell");
        expect(cells).toHaveLength(2);
        expect(cells[0]).toHaveTextContent("Marie");
    });

    it("does not render an action cell without row actions", () => {
        renderRow([]);
        expect(screen.getAllByRole("cell")).toHaveLength(1);
    });

    it("calls the action with the row when the action button is clicked", async () => {
        const onOpen = vi.fn();
        const onDelete = vi.fn();
        renderRow([
            { actionKey: "open", label: "Open", onClick: onOpen },
            { actionKey: "delete", label: "Delete", onClick: onDelete },
        ]);

        await user.click(screen.getByRole("button", { name: "delete" }));

        expect(onDelete).toHaveBeenCalledWith(row);
        expect(onOpen).not.toHaveBeenCalled();
    });

    it("offers the actions in a dropdown menu for small screens", async () => {
        const onOpen = vi.fn();
        renderRow([{ actionKey: "open", label: "Open", onClick: onOpen }]);

        await user.click(screen.getByTestId("btn_menu"));
        await user.click(await screen.findByRole("button", { name: "Open" }));

        expect(onOpen).toHaveBeenCalledWith(row);
    });

    it("offers every action both as button and in the mobile menu", () => {
        renderRow([{ actionKey: "open", label: "Open", onClick: vi.fn() }]);

        const actionCell = screen.getAllByRole("cell")[1];
        expect(within(actionCell).getByRole("button", { name: "open" })).toBeInTheDocument();
        expect(within(actionCell).getByTestId("btn_menu")).toBeInTheDocument();
    });

    it("hides actions whose isVisible returns false for the row", () => {
        renderRow([
            { actionKey: "open", label: "Open", onClick: vi.fn(), isVisible: (r) => r.hasProcess },
            { actionKey: "delete", label: "Delete", onClick: vi.fn() },
        ]);

        expect(screen.queryByRole("button", { name: "open" })).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "delete" })).toBeInTheDocument();
    });

    it("keeps the empty action cell but shows no menu when no action is visible", () => {
        renderRow([{ actionKey: "open", label: "Open", onClick: vi.fn(), isVisible: () => false }]);

        expect(screen.getAllByRole("cell")).toHaveLength(2);
        expect(screen.queryByRole("button")).not.toBeInTheDocument();
        expect(screen.queryByTestId("btn_menu")).not.toBeInTheDocument();
    });
});
