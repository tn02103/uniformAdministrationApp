import { CadetWithNonNullResignationProcess } from "@/types/resignationProcessTypes";
import { render, screen } from "@testing-library/react";
import ActiveResignationProcesses from "./ActiveResignationProcesses";

const member = {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    fullname: "Marie Becker",
    uniformIssued: [],
    materialIssued: [],
    resignationProcess: {
        createdAt: new Date("2023-11-16T09:45:25.000Z"),
        checklistItems: [],
        template: { name: "Standard" },
    },
} as unknown as CadetWithNonNullResignationProcess;

describe("<ActiveResignationProcesses />", () => {
    it("shows a no-data row when there are no active processes", () => {
        render(<ActiveResignationProcesses membersWithActiveProcess={[]} />);

        expect(screen.getByTestId("div_noData")).toHaveTextContent("resignation.managementOverview.noDataActive");
    });

    it("does not show the no-data row when there are active processes", () => {
        render(<ActiveResignationProcesses membersWithActiveProcess={[member]} />);

        expect(screen.getByText("Marie Becker")).toBeInTheDocument();
        expect(screen.queryByTestId("div_noData")).not.toBeInTheDocument();
    });
});
