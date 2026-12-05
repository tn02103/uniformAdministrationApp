import { render, screen } from "@testing-library/react";
import dayjs from "dayjs";
import { TableCol } from "./TableCol";
import { TableColumns } from "./TableTypes";

type Row = {
    id: string;
    name: string | null;
    createdAt: Date | null;
    process: { template: { name: string } } | null;
};

const row: Row = {
    id: "1",
    name: "Marie",
    createdAt: new Date("2023-11-16T09:45:00"),
    process: { template: { name: "Standard" } },
};

const renderCol = (column: TableColumns<Row>, data: Row = row) =>
    render(
        <table>
            <tbody>
                <tr>
                    <TableCol<Row> row={data} column={column} />
                </tr>
            </tbody>
        </table>
    );

describe("<TableCol />", () => {
    it("renders the value of a nested key path", () => {
        renderCol({ key: "process.template.name", label: "Template" });
        expect(screen.getByRole("cell")).toHaveTextContent("Standard");
    });

    it("renders an empty cell when a part of the path is null", () => {
        renderCol({ key: "process.template.name", label: "Template" }, { ...row, process: null });
        expect(screen.getByRole("cell")).toBeEmptyDOMElement();
    });

    it("renders an empty cell for null values", () => {
        renderCol({ key: "name", label: "Name" }, { ...row, name: null });
        expect(screen.getByRole("cell")).toBeEmptyDOMElement();
    });

    it("formats dates and datetimes", () => {
        const { unmount } = renderCol({ key: "createdAt", label: "Created", dataType: "date" });
        expect(screen.getByRole("cell")).toHaveTextContent(/^16\.11\.2023$/);
        unmount();

        renderCol({ key: "createdAt", label: "Created", dataType: "datetime" });
        expect(screen.getByRole("cell")).toHaveTextContent(dayjs(row.createdAt).format("DD.MM.YYYY HH:mm"));
    });

    it("renders an empty cell for a date column without a date", () => {
        renderCol({ key: "createdAt", label: "Created", dataType: "date" }, { ...row, createdAt: null });
        expect(screen.getByRole("cell")).toBeEmptyDOMElement();
    });

    it("uses the render function with the value and the whole row", () => {
        const renderFn = vi.fn((value: string | null, data: Row) => `${value} (${data.id})`);
        renderCol({ key: "name", label: "Name", render: renderFn });

        expect(renderFn).toHaveBeenCalledWith("Marie", row);
        expect(screen.getByRole("cell")).toHaveTextContent("Marie (1)");
    });

    it("hides the cell below the visible breakpoint", () => {
        renderCol({ key: "name", label: "Name", visibleBreakpoint: "md" });
        expect(screen.getByRole("cell")).toHaveClass("d-none", "d-md-table-cell");
    });
});
