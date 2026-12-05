import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import MemberResignationModal from "./MemberResignationModal";
import { resignMemberDirectly } from "@/dal/cadet/resignation";
import {createResignationProcess} from "@/dal/cadet/resignation/process";
import { useCadetUniformDescriptList, useCadetMaterialMap } from "@/dataFetcher/cadet";
import { toast } from "react-toastify";
import { ResignationProcessTemplateWithItems } from "@/types/resignationProcessTypes";

// ---- Mocks ----
vi.mock("@/dal/cadet/resignation", () => ({
    resignMemberDirectly: vi.fn(),
}));
vi.mock("@/dal/cadet/resignation/process", () => ({
    createResignationProcess: vi.fn(),
}));
    
vi.mock("@/dataFetcher/cadet", () => ({
    useCadetUniformDescriptList: vi.fn(),
    useCadetMaterialMap: vi.fn(),
}));
const mockPush = vi.fn();
vi.mock("next/navigation", () => ({
    useRouter: vi.fn(() => ({ refresh: vi.fn(), push: mockPush })),
    useParams: vi.fn(() => ({ locale: "de" })),
}));

// ---- Test data ----
const mockUniformLabels = [
    { id: "11111111-1111-4111-8111-111111111111", description: "Jacke-1" },
    { id: "22222222-2222-4222-8222-222222222222", description: "Hose-1" },
];
const mockMaterialMap = {
    "33333333-3333-4333-8333-333333333333": [
        { id: "44444444-4444-4444-8444-444444444444", typename: "Typ1", issued: 2, groupId: "33333333-3333-4333-8333-333333333333", groupName: "Gruppe1" },
    ],
    "55555555-5555-4555-8555-555555555555": [
        { id: "66666666-6666-4666-8666-666666666666", typename: "Typ2", issued: 1, groupId: "55555555-5555-4555-8555-555555555555", groupName: "Gruppe2" },
    ],
};
const mockTemplate: ResignationProcessTemplateWithItems = {
    id: "77777777-7777-4777-8777-777777777777",
    name: "Standardprozess",
    defaultProcess: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    checklistItemTemplates: [
        { id: "88888888-8888-4888-8888-888888888888", label: "Ausweis abgeben", sortOrder: 0, },
        { id: "99999999-9999-4999-8999-999999999999", label: "Schlüssel abgeben", sortOrder: 1 },
    ],
};
const mockTemplateAlt: ResignationProcessTemplateWithItems = {
    id: "aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
    name: "Alternativprozess",
    defaultProcess: false,
    createdAt: new Date(),
    updatedAt: new Date(),
    checklistItemTemplates: [
        { id: "bbbbbbb1-bbbb-4bbb-8bbb-bbbbbbbbbbb1", label: "Meldung abgeben", sortOrder: 0 },
    ],
};

const defaultProps = {
    cadetId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    resignationProcessEnabled: true,
    templates: [mockTemplate],
    onClose: vi.fn(),
};

function setup(props: Partial<typeof defaultProps> = {}) {
    return render(<MemberResignationModal {...defaultProps} {...props} />);
}

describe("<MemberResignationModal />", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(useCadetUniformDescriptList).mockReturnValue({ uniformLabels: mockUniformLabels });
        vi.mocked(useCadetMaterialMap).mockReturnValue({
            materialMap: mockMaterialMap,
            mutate: vi.fn(),
        });
        vi.mocked(createResignationProcess).mockResolvedValue({} as never);
        vi.mocked(resignMemberDirectly).mockResolvedValue(undefined);
    });

    describe("loading state", () => {
        it("shows a spinner when uniform labels are not yet loaded", () => {
            vi.mocked(useCadetUniformDescriptList).mockReturnValue({ uniformLabels: undefined });
            setup();
            // Modal body should show spinner, no form content
            expect(screen.getByRole("status")).toBeInTheDocument();
            expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
        });

        it("shows a spinner when material map is not yet loaded", () => {
            vi.mocked(useCadetMaterialMap).mockReturnValue({ materialMap: undefined, mutate: vi.fn() });
            setup();
            expect(screen.getByRole("status")).toBeInTheDocument();
            expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
        });
    });

    describe("step 1 — equipment confirmation", () => {
        it("renders uniform checkboxes checked by default", () => {
            setup();
            const uniformCheckbox1 = screen.getByRole("checkbox", { name: /Jacke-1/i });
            const uniformCheckbox2 = screen.getByRole("checkbox", { name: /Hose-1/i });
            expect(uniformCheckbox1).toBeChecked();
            expect(uniformCheckbox2).toBeChecked();
        });

        it("renders material checkboxes checked by default", () => {
            setup();
            expect(screen.getByRole("checkbox", { name: /Typ1/i })).toBeChecked();
            expect(screen.getByRole("checkbox", { name: /Typ2/i })).toBeChecked();
        });

        it("shows the 'Next' button when resignationProcessEnabled with templates", () => {
            setup();
            expect(screen.getByRole("button", { name: /actions\.next/i })).toBeInTheDocument();
        });

        it("shows the 'Save' button when there is no process step", () => {
            setup({ resignationProcessEnabled: false });
            expect(screen.getByRole("button", { name: /actions\.save/i })).toBeInTheDocument();
            expect(screen.queryByRole("button", { name: /actions\.next/i })).not.toBeInTheDocument();
        });

        it("shows the 'Save' button when resignationProcessEnabled but no templates exist", () => {
            setup({ templates: [] });
            expect(screen.getByRole("button", { name: /actions\.save/i })).toBeInTheDocument();
        });
    });

    describe("direct save (no process step)", () => {
        it("still submits direct return when process is enabled but no templates exist", async () => {
            setup({ resignationProcessEnabled: true, templates: [] });

            await userEvent.click(screen.getByRole("button", { name: /actions\.save/i }));

            expect(vi.mocked(resignMemberDirectly)).toHaveBeenCalledWith(
                expect.objectContaining({
                    cadetId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
                })
            );
            expect(vi.mocked(createResignationProcess)).not.toHaveBeenCalled();
        });

        it("calls returnCadetDirectly with all checked uniform and material IDs", async () => {
            setup({ resignationProcessEnabled: false });

            await userEvent.click(screen.getByRole("button", { name: /actions\.save/i }));

            expect(vi.mocked(resignMemberDirectly)).toHaveBeenCalledWith(
                expect.objectContaining({
                    cadetId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
                    selectedUniformIds: expect.arrayContaining(["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"]),
                    selectedMaterialIds: expect.arrayContaining(["44444444-4444-4444-8444-444444444444", "66666666-6666-4666-8666-666666666666"]),
                })
            );
        });

        it("calls returnCadetDirectly with only checked items when one uniform is unchecked", async () => {
            setup({ resignationProcessEnabled: false });

            await userEvent.click(screen.getByRole("checkbox", { name: /Jacke-1/i }));
            await userEvent.click(screen.getByRole("button", { name: /actions\.save/i }));

            const call = vi.mocked(resignMemberDirectly).mock.calls[0][0];
            expect(call.selectedUniformIds).not.toContain("11111111-1111-4111-8111-111111111111");
            expect(call.selectedUniformIds).toContain("22222222-2222-4222-8222-222222222222");
        });

        it("calls returnCadetDirectly with only checked items when one material is unchecked", async () => {
            setup({ resignationProcessEnabled: false });

            // Uncheck the first material (Typ1)
            await userEvent.click(screen.getByRole("checkbox", { name: /Typ1/i }));
            await userEvent.click(screen.getByRole("button", { name: /actions\.save/i }));

            const call = vi.mocked(resignMemberDirectly).mock.calls[0][0];
            expect(call.selectedMaterialIds).not.toContain("44444444-4444-4444-8444-444444444444");
            expect(call.selectedMaterialIds).toContain("66666666-6666-4666-8666-666666666666");
        });

        it("shows success toast and calls onClose after successful direct save", async () => {
            setup({ resignationProcessEnabled: false });

            await userEvent.click(screen.getByRole("button", { name: /actions\.save/i }));

            expect(vi.mocked(toast).success).toHaveBeenCalled();
            expect(defaultProps.onClose).toHaveBeenCalled();
        });

        it("redirects to the member list after successful direct save", async () => {
            setup({ resignationProcessEnabled: false });

            await userEvent.click(screen.getByRole("button", { name: /actions\.save/i }));

            expect(mockPush).toHaveBeenCalledWith("/de/app/cadet");
        });

        it("shows error toast when returnCadetDirectly throws", async () => {
            vi.mocked(resignMemberDirectly).mockRejectedValue(new Error("Network error"));
            setup({ resignationProcessEnabled: false });

            await userEvent.click(screen.getByRole("button", { name: /actions\.save/i }));

            expect(vi.mocked(toast).error).toHaveBeenCalled();
            expect(mockPush).not.toHaveBeenCalled();
        });
    });

    describe("two-step flow (with process)", () => {
        it("shows template selector, checklist items, and notes field on step 2", async () => {
            setup({ templates: [mockTemplate, mockTemplateAlt] });

            await userEvent.click(screen.getByRole("button", { name: /actions\.next/i }));

            expect(screen.getByRole("combobox")).toBeInTheDocument();
            expect(screen.getByRole("option", { name: /Standardprozess/i })).toBeInTheDocument();
            expect(screen.getByRole("option", { name: /Alternativprozess/i })).toBeInTheDocument();
            expect(screen.getByRole("checkbox", { name: /Ausweis abgeben/i })).toBeInTheDocument();
            expect(screen.getByRole("checkbox", { name: /Schlüssel abgeben/i })).toBeInTheDocument();
            expect(screen.getByRole("textbox", { name: /step2\.notesLabel/i })).toBeInTheDocument();
        });

        it("navigates to step 2 when clicking the 'Next' button", async () => {
            setup();

            await userEvent.click(screen.getByRole("button", { name: /actions\.next/i }));

            expect(screen.getByText(/step2\.header/i)).toBeInTheDocument();
            expect(screen.getByRole("checkbox", { name: /Ausweis abgeben/i })).toBeInTheDocument();
        });

        it("navigates back to step 1 when clicking the 'Back' button", async () => {
            setup();
            await userEvent.click(screen.getByRole("button", { name: /actions\.next/i }));

            await userEvent.click(screen.getByRole("button", { name: /actions\.back/i }));

            expect(screen.getByRole("checkbox", { name: /Jacke-1/i })).toBeInTheDocument();
        });

        it("shows 'Start process' as default button when checklist items are not all checked", async () => {
            setup();
            await userEvent.click(screen.getByRole("button", { name: /actions\.next/i }));

            // Find the split button primary action — it should be 'startProcess'
            const startProcessBtn = screen.getAllByText(/actions\.startProcess/i)[0];
            expect(startProcessBtn).toBeInTheDocument();
        });

        it("shows 'Save as completed' as default button when all checklist items are checked", async () => {
            setup();
            await userEvent.click(screen.getByRole("button", { name: /actions\.next/i }));

            // Check all items
            await userEvent.click(screen.getByRole("checkbox", { name: /Ausweis abgeben/i }));
            await userEvent.click(screen.getByRole("checkbox", { name: /Schlüssel abgeben/i }));

            // Primary split button should now be 'saveFinished'
            const saveFinishedBtns = screen.getAllByText(/actions\.saveFinished/i);
            expect(saveFinishedBtns.length).toBeGreaterThan(0);
        });

        it("calls createResignationProcess with selected uniform and material IDs when starting process", async () => {
            setup();
            await userEvent.click(screen.getByRole("button", { name: /actions\.next/i }));

            // Uncheck one uniform before submitting
            // (step 1 data should already be captured)
            await userEvent.click(screen.getAllByText(/actions\.startProcess/i)[0]);

            expect(vi.mocked(createResignationProcess)).toHaveBeenCalledWith(
                expect.objectContaining({
                    cadetId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
                    resignationProcessTemplateId: "77777777-7777-4777-8777-777777777777",
                    finished: false,
                    selectedUniformIds: expect.arrayContaining(["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"]),
                    selectedMaterialIds: expect.arrayContaining(["44444444-4444-4444-8444-444444444444", "66666666-6666-4666-8666-666666666666"]),
                })
            );
        });

        it("calls createResignationProcess with finished=true when saving as completed", async () => {
            setup();
            await userEvent.click(screen.getByRole("button", { name: /actions\.next/i }));

            // Check all items so the 'saveFinished' button becomes primary
            await userEvent.click(screen.getByRole("checkbox", { name: /Ausweis abgeben/i }));
            await userEvent.click(screen.getByRole("checkbox", { name: /Schlüssel abgeben/i }));

            // Click the primary split button (saveFinished)
            await userEvent.click(screen.getAllByText(/actions\.saveFinished/i)[0]);

            expect(vi.mocked(createResignationProcess)).toHaveBeenCalledWith(
                expect.objectContaining({
                    finished: true,
                })
            );
        });

        it("redirects to the member list after the process was created", async () => {
            setup();
            await userEvent.click(screen.getByRole("button", { name: /actions\.next/i }));
            await userEvent.click(screen.getAllByText(/actions\.startProcess/i)[0]);

            expect(vi.mocked(toast).success).toHaveBeenCalled();
            expect(mockPush).toHaveBeenCalledWith("/de/app/cadet");
        });

        it("does not pass unchecked uniform and material IDs to createResignationProcess", async () => {
            setup();

            // Uncheck uniform-1 and material Typ1 in step 1 before going to step 2
            await userEvent.click(screen.getByRole("checkbox", { name: /Jacke-1/i }));
            await userEvent.click(screen.getByRole("checkbox", { name: /Typ1/i }));
            await userEvent.click(screen.getByRole("button", { name: /actions\.next/i }));
            await userEvent.click(screen.getAllByText(/actions\.startProcess/i)[0]);

            const call = vi.mocked(createResignationProcess).mock.calls[0][0];
            expect(call.selectedUniformIds).not.toContain("11111111-1111-4111-8111-111111111111");
            expect(call.selectedUniformIds).toContain("22222222-2222-4222-8222-222222222222");
            expect(call.selectedMaterialIds).not.toContain("44444444-4444-4444-8444-444444444444");
            expect(call.selectedMaterialIds).toContain("66666666-6666-4666-8666-666666666666");
        });

        it("shows error toast when createResignationProcess throws", async () => {
            vi.mocked(createResignationProcess).mockRejectedValue(new Error("server error"));
            setup();
            await userEvent.click(screen.getByRole("button", { name: /actions\.next/i }));
            await userEvent.click(screen.getAllByText(/actions\.startProcess/i)[0]);

            expect(vi.mocked(toast).error).toHaveBeenCalled();
            expect(mockPush).not.toHaveBeenCalled();
        });
    });

    describe("step 2 — template, checklist and notes", () => {
        it("preselects the default template even when it is not the first one", async () => {
            setup({ templates: [mockTemplateAlt, mockTemplate] });
            await userEvent.click(screen.getByRole("button", { name: /actions\.next/i }));

            expect(screen.getByRole("combobox")).toHaveValue(mockTemplate.id);
            expect(screen.getByRole("checkbox", { name: /Ausweis abgeben/i })).toBeInTheDocument();
            expect(screen.queryByRole("checkbox", { name: /Meldung abgeben/i })).not.toBeInTheDocument();
        });

        it("does not show the template selector when only one template exists", async () => {
            setup();
            await userEvent.click(screen.getByRole("button", { name: /actions\.next/i }));

            expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
        });

        it("shows the checklist of another template after switching and submits with that template", async () => {
            setup({ templates: [mockTemplate, mockTemplateAlt] });
            await userEvent.click(screen.getByRole("button", { name: /actions\.next/i }));

            // check an item of the default template, then switch the template
            await userEvent.click(screen.getByRole("checkbox", { name: /Ausweis abgeben/i }));
            await userEvent.selectOptions(screen.getByRole("combobox"), mockTemplateAlt.id);

            expect(screen.getByRole("checkbox", { name: /Meldung abgeben/i })).toBeInTheDocument();
            expect(screen.queryByRole("checkbox", { name: /Ausweis abgeben/i })).not.toBeInTheDocument();

            await userEvent.click(screen.getAllByText(/actions\.startProcess/i)[0]);

            expect(vi.mocked(createResignationProcess)).toHaveBeenCalledWith(
                expect.objectContaining({
                    resignationProcessTemplateId: mockTemplateAlt.id,
                    // items of the previously selected template are not sent
                    preCheckedItemIds: [],
                })
            );
        });

        it("passes the checked checklist items and the notes to createResignationProcess", async () => {
            setup();
            await userEvent.click(screen.getByRole("button", { name: /actions\.next/i }));

            await userEvent.click(screen.getByRole("checkbox", { name: /Schlüssel abgeben/i }));
            await userEvent.type(screen.getByRole("textbox"), "ID card still missing");
            await userEvent.click(screen.getAllByText(/actions\.startProcess/i)[0]);

            expect(vi.mocked(createResignationProcess)).toHaveBeenCalledWith(
                expect.objectContaining({
                    preCheckedItemIds: ["99999999-9999-4999-8999-999999999999"],
                    inspectorComment: "ID card still missing",
                    finished: false,
                })
            );
        });

        it("does not send an empty notes field as inspectorComment", async () => {
            setup();
            await userEvent.click(screen.getByRole("button", { name: /actions\.next/i }));
            await userEvent.click(screen.getAllByText(/actions\.startProcess/i)[0]);

            expect(vi.mocked(createResignationProcess)).toHaveBeenCalledWith(
                expect.objectContaining({ inspectorComment: undefined, preCheckedItemIds: [] })
            );
        });
    });
});
