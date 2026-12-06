import { updateOrganisationAnonymizationConfig } from "@/dal/organisation";
import {
    changeResignationChecklistItemTemplateSortOrder,
    createResignationChecklistItemTemplate,
    deleteResignationChecklistItemTemplate,
    updateResignationChecklistItemTemplate,
} from "@/dal/cadet/resignation/checklistTemplate";
import {
    createResignationProcessTemplate,
    deleteResignationProcessTemplate,
    updateResignationProcessTemplate,
} from "@/dal/cadet/resignation/processTemplate";
import { ResignationChecklistItemTemplate, ResignationProcessTemplate } from "@/prisma/client";
import { act, render, screen, waitFor } from "@testing-library/react";
import { toast } from "react-toastify";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { ResignationProcessTemplateSection } from "./ResignationProcessTemplateSection";

vi.mock("@/dal/organisation", () => ({
    updateOrganisationAnonymizationConfig: vi.fn(),
}));
vi.mock("@/dal/cadet/resignation/processTemplate", () => ({
    createResignationProcessTemplate: vi.fn(),
    deleteResignationProcessTemplate: vi.fn(),
    updateResignationProcessTemplate: vi.fn(),
}));
vi.mock("@/dal/cadet/resignation/checklistTemplate", () => ({
    createResignationChecklistItemTemplate: vi.fn(),
    deleteResignationChecklistItemTemplate: vi.fn(),
    updateResignationChecklistItemTemplate: vi.fn(),
    changeResignationChecklistItemTemplateSortOrder: vi.fn(),
}));

// Render TemplateCard as a simple stub so we can assert disabled/enabled state
vi.mock("./TemplateCard", () => ({
    TemplateCard: vi.fn(({ template, disabled, onDelete, onToggleDefault, onRename, onDeleteChecklistItem, onAddChecklistItem, onRenameChecklistItem, onChecklistSortOrder }) => (
        <div data-testid={`template-card-${template.id}`} data-disabled={String(disabled)}>
            <span>{template.name}</span>
            {!disabled && (
                <>
                    <button onClick={() => onDelete(template)}>delete-{template.id}</button>
                    <button onClick={() => onToggleDefault(template)}>toggle-default-{template.id}</button>
                    <button onClick={() => onRename(template.id, "Renamed")}>rename-{template.id}</button>
                    {template.checklistItemTemplates.map((item: ResignationChecklistItemTemplate) => (
                        <button key={item.id} onClick={() => onDeleteChecklistItem(item.id)}>delete-item-{item.id}</button>
                    ))}
                    <button onClick={() => onAddChecklistItem(template.id, "New item")}>add-item-{template.id}</button>
                    {template.checklistItemTemplates.map((item: ResignationChecklistItemTemplate) => (
                        <button key={item.id} onClick={() => onRenameChecklistItem(item.id, "Renamed item")}>rename-item-{item.id}</button>
                    ))}
                    <button onClick={() => onChecklistSortOrder([...template.checklistItemTemplates].reverse(), template.checklistItemTemplates[0]?.id)}>reorder-{template.id}</button>
                </>
            )}
        </div>
    )),
}));

vi.mock("./CreateTemplateForm", () => ({
    CreateTemplateForm: vi.fn(({ onSave, onCancel }) => (
        <div data-testid="create-template-form">
            <button onClick={() => onSave({ name: "New Template", defaultProcess: false })}>submit-create</button>
            <button onClick={onCancel}>cancel-create</button>
        </div>
    )),
}));

type TemplateWithItems = ResignationProcessTemplate & { checklistItemTemplates: ResignationChecklistItemTemplate[] };

const checklistItem1: ResignationChecklistItemTemplate = {
    id: "ci-1",
    label: "Return trousers",
    sortOrder: 0,
    organisationId: "assoc-1",
    processTemplateId: "tpl-1",
};

const tpl1: TemplateWithItems = {
    id: "tpl-1",
    name: "Alpha",
    defaultProcess: false,
    organisationId: "assoc-1",
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
    checklistItemTemplates: [checklistItem1],
};
const tpl2: TemplateWithItems = {
    id: "tpl-2",
    name: "Beta",
    defaultProcess: true,
    organisationId: "assoc-1",
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
    checklistItemTemplates: [],
};

const defaultProps = {
    initialTemplates: [tpl1, tpl2],
    resignationProcessEnabled: true,
};

describe("<ResignationProcessTemplateSection />", () => {
    const user = userEvent.setup();

    beforeEach(() => {
        vi.mocked(updateOrganisationAnonymizationConfig).mockResolvedValue({
            resignationProcessEnabled: true,
            anonymizationMode: "MANUAL",
            anonymizationDelayDays: 0,
        });
        vi.mocked(createResignationProcessTemplate).mockResolvedValue([tpl1, tpl2, {
            ...tpl1,
            id: "tpl-new",
            name: "New Template",
            checklistItemTemplates: [],
        } as any]);
        vi.mocked(deleteResignationProcessTemplate).mockResolvedValue([tpl1]);
        vi.mocked(updateResignationProcessTemplate).mockResolvedValue([{ ...tpl1, name: "Renamed" }, tpl2] as any);
        vi.mocked(deleteResignationChecklistItemTemplate).mockResolvedValue([{ ...tpl1, checklistItemTemplates: [] }, tpl2] as any);
    });

    afterEach(() => vi.clearAllMocks());

    it("renders the section heading", () => {
        render(<ResignationProcessTemplateSection {...defaultProps} />);
        expect(screen.getByRole("heading", { name: /resignationProcess.header/i })).toBeInTheDocument();
    });

    it("renders the resignationProcessEnabled toggle", () => {
        render(<ResignationProcessTemplateSection {...defaultProps} />);
        expect(screen.getByRole("switch")).toBeInTheDocument();
    });

    it("toggle is checked when resignationProcessEnabled=true", () => {
        render(<ResignationProcessTemplateSection {...defaultProps} />);
        expect(screen.getByRole("switch")).toBeChecked();
    });

    it("toggle is unchecked when resignationProcessEnabled=false", () => {
        render(<ResignationProcessTemplateSection {...defaultProps} resignationProcessEnabled={false} />);
        expect(screen.getByRole("switch")).not.toBeChecked();
    });

    it("renders all template cards", () => {
        render(<ResignationProcessTemplateSection {...defaultProps} />);
        expect(screen.getByTestId("template-card-tpl-1")).toBeInTheDocument();
        expect(screen.getByTestId("template-card-tpl-2")).toBeInTheDocument();
    });

    it("passes disabled=false to TemplateCards when resignationProcessEnabled=true", () => {
        render(<ResignationProcessTemplateSection {...defaultProps} />);
        expect(screen.getByTestId("template-card-tpl-1")).toHaveAttribute("data-disabled", "false");
    });

    it("passes disabled=true to TemplateCards when resignationProcessEnabled=false", () => {
        render(<ResignationProcessTemplateSection {...defaultProps} resignationProcessEnabled={false} />);
        expect(screen.getByTestId("template-card-tpl-1")).toHaveAttribute("data-disabled", "true");
    });

    it("calls updateOrganisationAnonymizationConfig when toggle is changed", async () => {
        render(<ResignationProcessTemplateSection {...defaultProps} />);
        await user.click(screen.getByRole("switch"));
        expect(updateOrganisationAnonymizationConfig).toHaveBeenCalledWith({ resignationProcessEnabled: false });
    });

    it("shows success toast after toggle saved", async () => {
        const { toast } = await import("react-toastify");
        render(<ResignationProcessTemplateSection {...defaultProps} />);
        await user.click(screen.getByRole("switch"));
        expect(toast.success).toHaveBeenCalledTimes(1);
    });

    it("shows error toast when toggle save fails", async () => {
        vi.mocked(updateOrganisationAnonymizationConfig).mockRejectedValue(new Error("fail"));
        const { toast } = await import("react-toastify");
        render(<ResignationProcessTemplateSection {...defaultProps} />);
        await user.click(screen.getByRole("switch"));
        expect(toast.error).toHaveBeenCalledTimes(1);
    });

    it("shows 'no templates' message when list is empty", () => {
        render(<ResignationProcessTemplateSection {...defaultProps} initialTemplates={[]} />);
        expect(screen.getByText(/resignationProcess.noTemplates/i)).toBeInTheDocument();
    });

    it("shows add-template button", () => {
        render(<ResignationProcessTemplateSection {...defaultProps} />);
        expect(screen.getByRole("button", { name: /resignationProcess.addTemplate/i })).toBeInTheDocument();
    });

    it("shows CreateTemplateForm when add-template button is clicked", async () => {
        render(<ResignationProcessTemplateSection {...defaultProps} />);
        await user.click(screen.getByRole("button", { name: /resignationProcess.addTemplate/i }));
        expect(screen.getByTestId("create-template-form")).toBeInTheDocument();
    });

    it("hides CreateTemplateForm and adds card on successful create", async () => {
        render(<ResignationProcessTemplateSection {...defaultProps} />);
        await user.click(screen.getByRole("button", { name: /resignationProcess.addTemplate/i }));
        await user.click(screen.getByRole("button", { name: /submit-create/i }));
        expect(screen.queryByTestId("create-template-form")).not.toBeInTheDocument();
        expect(screen.getByTestId("template-card-tpl-new")).toBeInTheDocument();
    });

    it("hides CreateTemplateForm on cancel", async () => {
        render(<ResignationProcessTemplateSection {...defaultProps} />);
        await user.click(screen.getByRole("button", { name: /resignationProcess.addTemplate/i }));
        await user.click(screen.getByRole("button", { name: /cancel-create/i }));
        expect(screen.queryByTestId("create-template-form")).not.toBeInTheDocument();
    });

    it("removes template card after handleDeleteTemplate resolves", async () => {
        const { useModal } = await import("@/components/modals/modalProvider");
        render(<ResignationProcessTemplateSection {...defaultProps} />);
        await user.click(screen.getByRole("button", { name: /delete-tpl-1/i }));
        const { simpleWarningModal } = vi.mocked(useModal)();
        expect(simpleWarningModal).toHaveBeenCalledTimes(1);
        await act(async () => {
            vi.mocked(simpleWarningModal).mock.calls[0][0].primaryFunction();
        });
        expect(deleteResignationProcessTemplate).toHaveBeenCalledWith({ id: "tpl-1" });
    });

    it("hides the toggle but keeps its label when there are no templates", () => {
        render(<ResignationProcessTemplateSection initialTemplates={[]} resignationProcessEnabled={false} />);
        expect(screen.queryByRole("switch")).not.toBeInTheDocument();
        expect(screen.getByText(/resignationProcessEnabled/i)).toBeInTheDocument();
    });

    it("hides the toggle and shows it as disabled after the last template was deleted", async () => {
        vi.mocked(deleteResignationProcessTemplate).mockResolvedValue([]);
        const { useModal } = await import("@/components/modals/modalProvider");
        render(<ResignationProcessTemplateSection initialTemplates={[tpl1]} resignationProcessEnabled={true} />);
        expect(screen.getByRole("switch")).toBeChecked();

        await user.click(screen.getByRole("button", { name: /delete-tpl-1/i }));
        const { simpleWarningModal } = vi.mocked(useModal)();
        await act(async () => {
            vi.mocked(simpleWarningModal).mock.calls[0][0].primaryFunction();
        });

        expect(screen.queryByRole("switch")).not.toBeInTheDocument();
        expect(screen.queryByTestId("template-card-tpl-1")).not.toBeInTheDocument();
        expect(screen.getByText(/noTemplates/i)).toBeInTheDocument();
    });

    it("shows the toggle unchecked after creating the first template", async () => {
        vi.mocked(createResignationProcessTemplate).mockResolvedValue([tpl1] as never);
        render(<ResignationProcessTemplateSection initialTemplates={[]} resignationProcessEnabled={false} />);

        await user.click(screen.getByRole("button", { name: /addTemplate/i }));
        await user.click(screen.getByRole("button", { name: /submit-create/i }));

        expect(screen.getByRole("switch")).not.toBeChecked();
        expect(screen.getByTestId("template-card-tpl-1")).toHaveAttribute("data-disabled", "true");
    });

    it("asks for confirmation before deleting a checklist item", async () => {
        const { useModal } = await import("@/components/modals/modalProvider");
        render(<ResignationProcessTemplateSection {...defaultProps} />);

        await user.click(screen.getByRole("button", { name: /delete-item-ci-1/i }));

        const { simpleWarningModal } = vi.mocked(useModal)();
        expect(simpleWarningModal).toHaveBeenCalledTimes(1);
        expect(vi.mocked(simpleWarningModal).mock.calls[0][0].header).toMatch(/checklist\.delete\.header/);
        expect(deleteResignationChecklistItemTemplate).not.toHaveBeenCalled();
    });

    it("deletes the checklist item after the confirmation", async () => {
        const { useModal } = await import("@/components/modals/modalProvider");
        render(<ResignationProcessTemplateSection {...defaultProps} />);

        await user.click(screen.getByRole("button", { name: /delete-item-ci-1/i }));
        const { simpleWarningModal } = vi.mocked(useModal)();
        await act(async () => {
            vi.mocked(simpleWarningModal).mock.calls[0][0].primaryFunction();
        });

        expect(deleteResignationChecklistItemTemplate).toHaveBeenCalledWith({ id: "ci-1" });
        expect(screen.queryByRole("button", { name: /delete-item-ci-1/i })).not.toBeInTheDocument();
    });

    it("renames template after handleRenameTemplate resolves", async () => {
        render(<ResignationProcessTemplateSection {...defaultProps} />);
        await user.click(screen.getByRole("button", { name: /rename-tpl-1/i }));
        expect(updateResignationProcessTemplate).toHaveBeenCalledWith({ id: "tpl-1", name: "Renamed" });
    });

    describe("error handling and remaining handlers", () => {
        const confirmDeleteTemplate = async () => {
            const { useModal } = await import("@/components/modals/modalProvider");
            await user.click(screen.getByRole("button", { name: /delete-tpl-1/i }));
            const { simpleWarningModal } = vi.mocked(useModal)();
            await act(async () => {
                vi.mocked(simpleWarningModal).mock.calls[0][0].primaryFunction();
            });
        };

        afterEach(() => vi.clearAllMocks());

        it("shows a specific error and keeps the card when the template has active processes", async () => {
            vi.mocked(deleteResignationProcessTemplate).mockRejectedValue(new Error("Cannot delete template with active return processes"));
            render(<ResignationProcessTemplateSection {...defaultProps} />);

            await confirmDeleteTemplate();

            await waitFor(() => expect(toast.error).toHaveBeenCalledWith("admin.settings.resignationProcess.delete.activeProcessError"));
            expect(screen.getByTestId("template-card-tpl-1")).toBeInTheDocument();
        });

        it("shows a generic error when deleting the template fails for another reason", async () => {
            vi.mocked(deleteResignationProcessTemplate).mockRejectedValue(new Error("unknown"));
            render(<ResignationProcessTemplateSection {...defaultProps} />);

            await confirmDeleteTemplate();

            await waitFor(() => expect(toast.error).toHaveBeenCalledWith("admin.settings.resignationProcess.delete.error"));
        });

        it("toggles the default flag of a template", async () => {
            render(<ResignationProcessTemplateSection {...defaultProps} />);

            await user.click(screen.getByRole("button", { name: /toggle-default-tpl-1/i }));
            expect(updateResignationProcessTemplate).toHaveBeenCalledWith({ id: "tpl-1", defaultProcess: true });

            await user.click(screen.getByRole("button", { name: /toggle-default-tpl-2/i }));
            expect(updateResignationProcessTemplate).toHaveBeenCalledWith({ id: "tpl-2", defaultProcess: false });
        });

        it("shows an error toast when updating a template fails", async () => {
            vi.mocked(updateResignationProcessTemplate).mockRejectedValue(new Error("failed"));
            render(<ResignationProcessTemplateSection {...defaultProps} />);

            await user.click(screen.getByRole("button", { name: /toggle-default-tpl-1/i }));

            await waitFor(() => expect(toast.error).toHaveBeenCalledWith("admin.settings.resignationProcess.update.error"));
        });

        it("shows an error toast and no form change when creating a template fails", async () => {
            vi.mocked(createResignationProcessTemplate).mockRejectedValue(new Error("failed"));
            render(<ResignationProcessTemplateSection {...defaultProps} />);

            await user.click(screen.getByRole("button", { name: /addTemplate/i }));
            await user.click(screen.getByRole("button", { name: /submit-create/i }));

            await waitFor(() => expect(toast.error).toHaveBeenCalledWith("admin.settings.resignationProcess.create.error"));
            expect(screen.getAllByTestId(/template-card-/)).toHaveLength(2);
        });

        it("adds a checklist item and shows the returned templates", async () => {
            vi.mocked(createResignationChecklistItemTemplate).mockResolvedValue([tpl1, { ...tpl2, name: "Beta updated" }] as never);
            render(<ResignationProcessTemplateSection {...defaultProps} />);

            await user.click(screen.getByRole("button", { name: /add-item-tpl-2/i }));

            expect(createResignationChecklistItemTemplate).toHaveBeenCalledWith({ resignationProcessTemplateId: "tpl-2", label: "New item" });
            expect(await screen.findByText("Beta updated")).toBeInTheDocument();
        });

        it("renames a checklist item", async () => {
            vi.mocked(updateResignationChecklistItemTemplate).mockResolvedValue([tpl1, tpl2] as never);
            render(<ResignationProcessTemplateSection {...defaultProps} />);

            await user.click(screen.getByRole("button", { name: /rename-item-ci-1/i }));

            expect(updateResignationChecklistItemTemplate).toHaveBeenCalledWith({ id: "ci-1", label: "Renamed item" });
        });

        it("changes the sort order with the new index of the moved item", async () => {
            const checklistItem2 = { ...checklistItem1, id: "ci-2", label: "Return jacket", sortOrder: 1 };
            const tplWithTwoItems = { ...tpl1, checklistItemTemplates: [checklistItem1, checklistItem2] };
            vi.mocked(changeResignationChecklistItemTemplateSortOrder).mockResolvedValue([tplWithTwoItems, tpl2] as never);
            render(<ResignationProcessTemplateSection initialTemplates={[tplWithTwoItems, tpl2]} resignationProcessEnabled={true} />);

            // moves ci-1 behind ci-2
            await user.click(screen.getByRole("button", { name: /reorder-tpl-1/i }));

            expect(changeResignationChecklistItemTemplateSortOrder).toHaveBeenCalledWith({ checklistItemId: "ci-1", newPosition: 1 });
        });

        it.each([
            ["adding", /add-item-tpl-1/i, createResignationChecklistItemTemplate, "admin.settings.resignationProcess.checklist.create.error"],
            ["renaming", /rename-item-ci-1/i, updateResignationChecklistItemTemplate, "admin.settings.resignationProcess.checklist.update.error"],
            ["reordering", /reorder-tpl-1/i, changeResignationChecklistItemTemplateSortOrder, "admin.settings.resignationProcess.checklist.sortOrder.error"],
        ] as const)("shows an error toast when %s a checklist item fails", async (_action, buttonName, dalFunction, errorKey) => {
            vi.mocked(dalFunction).mockRejectedValue(new Error("failed"));
            render(<ResignationProcessTemplateSection {...defaultProps} />);

            await user.click(screen.getByRole("button", { name: buttonName }));

            await waitFor(() => expect(toast.error).toHaveBeenCalledWith(errorKey));
        });
    });
});
