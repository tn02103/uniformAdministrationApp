import { render, screen, within } from "@testing-library/react";
import { Table } from "./Table";

type Row = { id: string; name: string };

const columns = [{ key: "name" as const, label: "Name" }];
const rowActions = [{ actionKey: "open", label: "open", onClick: vi.fn() }];

describe("<Table />", () => {
    it("shows the no-data row spanning all columns when data is empty", () => {
        render(<Table<Row> data={[]} columns={columns} rowActions={rowActions} getRowId={(row) => row.id} noDataText="Nothing here" />);

        const row = screen.getByTestId("div_noData");
        expect(row).toHaveTextContent("Nothing here");
        expect(within(row).getByRole("cell")).toHaveAttribute("colspan", "2");
    });

    it("does not show the no-data row when data is present", () => {
        render(<Table<Row> data={[{ id: "1", name: "Marie" }]} columns={columns} getRowId={(row) => row.id} noDataText="Nothing here" />);

        expect(screen.getByText("Marie")).toBeInTheDocument();
        expect(screen.queryByTestId("div_noData")).not.toBeInTheDocument();
    });

    it("does not show a no-data row when no text is provided", () => {
        render(<Table<Row> data={[]} columns={columns} getRowId={(row) => row.id} />);

        expect(screen.queryByTestId("div_noData")).not.toBeInTheDocument();
    });
});
