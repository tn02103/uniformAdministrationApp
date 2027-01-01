import { InspectionReview } from "@/types/deficiencyTypes";
import { ClosedInspectionReportOffcanvas } from "./ClosedInspectionReportOffcanvas";
import { useClosedInspectionReport } from "@/dataFetcher/inspection";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("@/dataFetcher/inspection", () => ({
    useClosedInspectionList: vi.fn().mockReturnValue({ closedInspectionList: [] }),
    useClosedInspectionReport: vi.fn(),
}));

const mockReport: InspectionReview = {
    id: "insp-1",
    name: "Kontrolle Januar",
    date: "2026-01-15",
    timeStart: "09:00",
    timeEnd: "12:00",
    activeCadets: 3,
    cadetsInspected: 1,
    deregisteredCadets: 1,
    resignedCadets: 1,
    missingCadets: 1,
    missingTwiceCadets: 11,
    missingThreeTimesCadets: 31,
    missingFourTimesCadets: 32,
    resignationsOpenBefore: 33,
    resignationsFinished: 34,
    activeUniformDeficiencies: 35,
    activeCadetDeficiencies: 36,
    deficiencyTypeCounts: [],
    incompleteUniformCadets: 12,
    reserveItemsIssued: 13,
    cadetsWithOpenDeficiencies: 14,
    resignationsStarted: 1,
    resignationsActive: 6,
    resignationsWithOpenItems: 5,
    newDeficiencies: 1,
    activeDeficiencies: 7,
    resolvedDeficiencies: 0,
    cadetList: [
        {
            cadet: { id: "c1", firstname: "Max", lastname: "Mustermann" },
            attendanceStatus: "inspected",
            uniformState: "complete",
            lastInspection: { id: "li1", date: "2026-01-15" },
            activeDeficiencyCount: 0,
            newlyClosedDeficiencyCount: 0,
            overalClosedDeficiencyCount: 0,
        },
        {
            cadet: { id: "c2", firstname: "Anna", lastname: "Schmidt" },
            attendanceStatus: "excused",
            uniformState: "incomplete",
            lastInspection: undefined,
            activeDeficiencyCount: 1,
            newlyClosedDeficiencyCount: 0,
            overalClosedDeficiencyCount: 0,
        },
        {
            cadet: { id: "c3", firstname: "Tom", lastname: "Klein" },
            attendanceStatus: "missing",
            uniformState: "complete",
            lastInspection: undefined,
            activeDeficiencyCount: 0,
            newlyClosedDeficiencyCount: 0,
            overalClosedDeficiencyCount: 0,
        },
        {
            cadet: { id: "c4", firstname: "Lea", lastname: "Gross" },
            attendanceStatus: "resigned",
            uniformState: "returned",
            lastInspection: undefined,
            activeDeficiencyCount: 0,
            newlyClosedDeficiencyCount: 0,
            overalClosedDeficiencyCount: 0,
        },
    ],
    activeDeficiencyList: [
        {
            id: "def-1",
            description: "Hemd fehlt",
            comment: "",
            deficiencyType: { id: "dt1", name: "Uniform", dependent: "cadet", relation: "cadet" },
            new: false,
        },
        {
            id: "def-2",
            description: "Schuhe falsch",
            comment: "",
            deficiencyType: { id: "dt1", name: "Uniform", dependent: "cadet", relation: "cadet" },
            new: true,
        },
    ],
};

describe("<ClosedInspectionReportOffcanvas />", () => {
    beforeEach(() => {
        vi.mocked(useClosedInspectionReport).mockReturnValue({ inspectionReport: mockReport });
    });

    afterEach(() => {
        vi.clearAllMocks();
    });

    it("renders summary section with correct data", () => {
        render(
            <ClosedInspectionReportOffcanvas inspectionId="insp-1" onClose={vi.fn()} />
        );

        expect(screen.getByRole("dialog")).toBeInTheDocument();
        expect(screen.getByText(/: Kontrolle Januar$/)).toBeInTheDocument();
        expect(screen.getByText("15.01.2026 · 09:00 - 12:00")).toBeInTheDocument();
    });

    it("renders cadet list with attendanceStatus column", () => {
        render(
            <ClosedInspectionReportOffcanvas inspectionId="insp-1" onClose={vi.fn()} />
        );

        expect(screen.getByText("Mustermann, Max")).toBeInTheDocument();
        expect(screen.getByText("Schmidt, Anna")).toBeInTheDocument();
        expect(screen.getByText("Klein, Tom")).toBeInTheDocument();

        // sorted by name, attendance labels via i18n mock: scope.key pattern
        const attendance = screen.getAllByRole("row").slice(1)
            .map((row) => within(row).getAllByRole("cell")[1].textContent?.split(".").pop());
        expect(attendance).toEqual(["resigned", "missing", "inspected", "excused"]);
        const uniform = screen.getAllByRole("row").slice(1)
            .map((row) => within(row).getAllByRole("cell")[2].textContent?.split(".").pop());
        expect(uniform).toEqual(["returned", "complete", "complete", "incomplete"]);
    });

    it("filters the cadet list by attendance", async () => {
        const user = userEvent.setup();
        const { rerender } = render(
            <ClosedInspectionReportOffcanvas inspectionId="insp-1" onClose={vi.fn()} />
        );
        const names = () => screen.getAllByRole("row").slice(1)
            .map((row) => within(row).getAllByRole("cell")[0].textContent);
        const all = screen.getByRole("button", { name: /filter.all \(4\)/ });
        const missing = screen.getByRole("button", { name: /attendanceStatus.missing \(1\)/ });
        expect(all).toHaveAttribute("aria-pressed", "true");

        await user.click(missing);
        expect(names()).toEqual(["Klein, Tom"]);
        expect(missing).toHaveAttribute("aria-pressed", "true");
        expect(all).toHaveAttribute("aria-pressed", "false");

        await user.click(all);
        expect(names()).toHaveLength(4);

        // another inspection starts without filter, and without buttons for a state nobody has
        await user.click(missing);
        vi.mocked(useClosedInspectionReport).mockReturnValue({
            inspectionReport: { ...mockReport, id: "insp-2", cadetList: mockReport.cadetList.slice(0, 2) },
        });
        rerender(<ClosedInspectionReportOffcanvas inspectionId="insp-2" onClose={vi.fn()} />);
        expect(names()).toHaveLength(2);
        expect(screen.queryByRole("button", { name: /attendanceStatus.missing/ })).not.toBeInTheDocument();
    });

    it("XLSX download button has correct href", () => {
        render(
            <ClosedInspectionReportOffcanvas inspectionId="insp-1" onClose={vi.fn()} />
        );

        const dialog = screen.getByRole("dialog");
        const downloadLink = within(dialog).getByRole("link", { name: /actions.downloadXlsx/i });
        expect(downloadLink).toHaveAttribute("href", "/api/inspection/insp-1/report");
    });

    it("shows the figures in four cards", () => {
        render(
            <ClosedInspectionReportOffcanvas inspectionId="insp-1" onClose={vi.fn()} />
        );

        const values = (block: string) =>
            within(screen.getByRole("region", { name: new RegExp(`overview.${block}$`) }))
                .getAllByRole("definition").map(e => e.textContent);
        expect(values("members")).toEqual(["1 (33 %)", "1", "1", "11", "31", "32"]);
        expect(values("uniform")).toEqual(["12", "13"]);
        expect(values("resignations")).toEqual(["33", "1", "34", "6", "5", "1"]);
        // open deficiencies as of the inspection day, not the length of today's list (2)
        expect(values("deficiencies")).toEqual(["7", "36", "35", "1", "0", "14"]);
    });

    it("shows no percentage without active members", () => {
        vi.mocked(useClosedInspectionReport).mockReturnValue({ inspectionReport: { ...mockReport, activeCadets: 0, cadetsInspected: 0 } });
        render(
            <ClosedInspectionReportOffcanvas inspectionId="insp-1" onClose={vi.fn()} />
        );
        expect(screen.queryByText(/%\)/)).not.toBeInTheDocument();
    });
});
