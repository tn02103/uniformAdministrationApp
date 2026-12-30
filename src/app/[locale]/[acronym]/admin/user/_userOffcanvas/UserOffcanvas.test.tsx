import { useModal } from "@/components/modals/modalProvider";
import { AuthRole } from "@/lib/AuthRoles";
import { User } from "@/types/userTypes";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { vi, type Mock } from "vitest";
import { UserOffcanvas } from "./UserOffcanvas";
import { setTimeout } from "timers/promises";
import { toast } from "react-toastify";
import { UserFormInput } from "@/zod/user";

const mockUser: User = {
    id: "user-1",
    name: "John Doe",
    username: "johndoe",
    email: "john@example.com",
    role: AuthRole.user,
    active: true,
};

const mockMutate = vi.fn();
const mockSetSelectedUserId = vi.fn();
const mocksetEditable = vi.fn();

const mockAdminTriggerPasswordReset = vi.hoisted(() => vi.fn());
const mockUpdateUser = vi.hoisted(() => vi.fn());
const mockDeleteUser = vi.hoisted(() => vi.fn());
const mockCreateUser = vi.hoisted(() => vi.fn());
const mockAdminLogoutUserEverywhere = vi.hoisted(() => vi.fn());

vi.mock("@/dal/user", () => ({
    adminTriggerPasswordReset: mockAdminTriggerPasswordReset,
    updateUser: mockUpdateUser,
    deleteUser: mockDeleteUser,
    createUser: mockCreateUser,
    adminLogoutUserEverywhere: mockAdminLogoutUserEverywhere,
}));

// Has its own test file
vi.mock("./UserOffcanvasMfaSection", () => ({
    UserOffcanvasMfaSection: ({ userId }: { userId: string }) => <div data-testid="section_userMfa">{userId}</div>,
}));

// Modal mocks come from vitest/setup-components.tsx — no local vi.mock needed.
// Access via the already-mocked useModal() return value.
const {
    dangerConfirmationModal: mockDangerConfirmationModal,
    simpleYesNoModal: mockSimpleYesNoModal,
    showMessageModal: mockShowMessageModal,
    simpleErrorModal: mockSimpleErrorModal,
    simpleWarningModal: mockSimpleWarningModal,
} = vi.mocked(useModal)();

describe("<UserOffcanvas />", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockAdminTriggerPasswordReset.mockResolvedValue({ success: true as const, tempPassword: 'aB3k-mP7x2' });
        mockUpdateUser.mockResolvedValue(mockUser);
        mockDeleteUser.mockResolvedValue(undefined);
        mockCreateUser.mockResolvedValue(undefined);
    });

    it("renders offcanvas with existing user details", () => {
        render(
            <UserOffcanvas
                user={mockUser}
                editable={false}
                setSelectedUserId={mockSetSelectedUserId}
                setEditable={mocksetEditable}
                mutate={mockMutate}
            />
        );

        expect(screen.getByText(mockUser.name)).toBeInTheDocument();
        expect(screen.getByDisplayValue(mockUser.name)).toBeInTheDocument();
        expect(screen.getByDisplayValue(mockUser.username)).toBeInTheDocument();
        expect(screen.getByDisplayValue(mockUser.email)).toBeInTheDocument();
    });

    it("renders create form when user is null", () => {
        render(
            <UserOffcanvas
                user={null}
                editable={true}
                setSelectedUserId={mockSetSelectedUserId}
                setEditable={mocksetEditable}
                mutate={mockMutate}
            />
        );

        // correct text
        expect(screen.getByRole("heading", { name: "common.actions.create" })).toBeInTheDocument();
        // expect inputs to be editable
        expect(screen.getByRole("textbox", { name: /label.name/ })).toHaveValue("");
        expect(screen.getByRole("textbox", { name: /label.username/ })).toHaveValue("");
        expect(screen.getByRole("textbox", { name: /label.email/ })).toHaveValue("");
        expect(screen.getByRole("combobox", { name: /label.role/ })).toHaveValue("1");

        expect(screen.getByLabelText(/label.name/)).toBeEnabled();
        expect(screen.getByLabelText(/label.username/)).toBeEnabled();
        expect(screen.getByLabelText(/label.email/)).toBeEnabled();
        expect(screen.getByLabelText(/label.role/)).toBeEnabled();

        // expect buttons to be enabled
        expect(screen.getByRole("button", { name: "common.actions.create" })).toBeEnabled();
        expect(screen.getByRole("button", { name: "common.actions.cancel" })).toBeEnabled();
    });

    it("updates form fields when user prop changes", () => {
        const { rerender } = render(
            <UserOffcanvas
                user={mockUser}
                editable={false}
                setSelectedUserId={mockSetSelectedUserId}
                setEditable={mocksetEditable}
                mutate={mockMutate}
            />
        );

        expect(screen.getByDisplayValue(mockUser.name)).toBeInTheDocument();

        rerender(
            <UserOffcanvas
                user={{
                    ...mockUser,
                    name: "Jane Doe",
                    username: "janedoe",
                    email: "jane@example.com"
                }}
                setSelectedUserId={mockSetSelectedUserId}
                setEditable={mocksetEditable}
                editable={false}
                mutate={mockMutate}
            />
        );

        expect(screen.getByDisplayValue("Jane Doe")).toBeInTheDocument();
        expect(screen.getByDisplayValue("janedoe")).toBeInTheDocument();
        expect(screen.getByDisplayValue("jane@example.com")).toBeInTheDocument();
    });

    describe("modal handling", () => {

        it("shows enabled buttons for existing user", () => {
            render(
                <UserOffcanvas
                    user={mockUser}
                    editable={false}
                    setSelectedUserId={mockSetSelectedUserId}
                    setEditable={mocksetEditable}
                    mutate={mockMutate}
                />
            );

            const editButton = screen.getByText("common.actions.edit");
            expect(editButton).toBeInTheDocument();
            expect(editButton).toBeEnabled();

            const deleteButton = screen.getByText("common.actions.delete");
            expect(deleteButton).toBeInTheDocument();
            expect(deleteButton).toBeEnabled();

            const resetPasswordButton = screen.getByRole("button", { name: /resetPassword/ });
            expect(resetPasswordButton).toBeInTheDocument();
            expect(resetPasswordButton).toBeEnabled();
        });

        it("opens delete confirmation modal when delete button is clicked", async () => {
            const user = userEvent.setup();
            render(
                <UserOffcanvas
                    editable={false}
                    user={mockUser}
                    setSelectedUserId={mockSetSelectedUserId}
                    setEditable={mocksetEditable}
                    mutate={mockMutate}
                />
            );

            const deleteButton = screen.getByRole("button", { name: "common.actions.delete" });
            await user.click(deleteButton);

            expect(mockDangerConfirmationModal).toHaveBeenCalled();
        });

        it("opens confirmation modal when reset password button is clicked", async () => {
            const user = userEvent.setup();
            render(
                <UserOffcanvas
                    user={mockUser}
                    setSelectedUserId={mockSetSelectedUserId}
                    setEditable={mocksetEditable}
                    editable={false}
                    mutate={mockMutate}
                />
            );

            const resetPasswordButton = screen.getByRole("button", { name: /resetPassword/ });
            await user.click(resetPasswordButton);

            expect(mockSimpleYesNoModal).toHaveBeenCalled();
        });
    });

    describe("edit mode", () => {
        it("switches to edit mode when edit button is clicked", async () => {
            const user = userEvent.setup();
            const { rerender } = render(
                <UserOffcanvas
                    user={mockUser}
                    setSelectedUserId={mockSetSelectedUserId}
                    setEditable={mocksetEditable}
                    mutate={mockMutate}
                    editable={false}
                />
            );
            // expect forminputs to be disabled
            expect(screen.getByRole("textbox", { name: /label.name/ })).toBeDisabled();
            expect(screen.getByRole("textbox", { name: /label.username/ })).toBeDisabled();
            expect(screen.getByRole("textbox", { name: /label.email/ })).toBeDisabled();
            expect(screen.queryByRole("combobox", { name: /label.role/ })).not.toBeInTheDocument();
            expect(screen.getByText(/label.role/)).toBeInTheDocument();

            const editButton = screen.getByRole("button", { name: /actions.edit/ });
            await user.click(editButton);

            expect(mocksetEditable).toHaveBeenCalledWith(true);
            rerender(
                <UserOffcanvas
                    user={mockUser}
                    setSelectedUserId={mockSetSelectedUserId}
                    setEditable={mocksetEditable}
                    mutate={mockMutate}
                    editable={true}
                />
            );

            // expect forminputs to be enabled
            expect(screen.getByRole("textbox", { name: /label.name/ })).toBeEnabled();
            expect(screen.getByRole("textbox", { name: /label.username/ })).toBeEnabled();
            expect(screen.getByRole("textbox", { name: /label.email/ })).toBeEnabled();
            expect(screen.getByRole("combobox", { name: /label.role/ })).toBeEnabled();

            // expect save, cancel button to be enabled
            expect(screen.getByRole("button", { name: /actions.save/ })).toBeEnabled();
            expect(screen.getByRole("button", { name: /actions.cancel/ })).toBeEnabled();
        });

        it("renders form fiels in plaintext when not in edit mode", () => {
            const { rerender } = render(
                <UserOffcanvas
                    user={mockUser}
                    editable={false}
                    setSelectedUserId={mockSetSelectedUserId}
                    setEditable={mocksetEditable}
                    mutate={mockMutate}
                />
            );

            // expect forminputs to have *plaintext in classname
            expect(screen.getByRole("textbox", { name: /label.name/ })).toHaveClass(/plaintext/);
            expect(screen.getByRole("textbox", { name: /label.username/ })).toHaveClass(/plaintext/);
            expect(screen.getByRole("textbox", { name: /label.email/ })).toHaveClass(/plaintext/);

            // toggle to editable
            rerender(
                <UserOffcanvas
                    user={mockUser}
                    setSelectedUserId={mockSetSelectedUserId}
                    setEditable={mocksetEditable}
                    mutate={mockMutate}
                    editable={true}
                />
            );


            // expect forminputs to not have *plaintext in classname
            expect(screen.getByRole("textbox", { name: /label.name/ })).not.toHaveClass(/plaintext/);
            expect(screen.getByRole("textbox", { name: /label.username/ })).not.toHaveClass(/plaintext/);
            expect(screen.getByRole("textbox", { name: /label.email/ })).not.toHaveClass(/plaintext/);
        });

        it("renders role options in select field", () => {
            render(
                <UserOffcanvas
                    user={mockUser}
                    editable={true}
                    setSelectedUserId={mockSetSelectedUserId}
                    setEditable={mocksetEditable}
                    mutate={mockMutate}
                />
            );

            expect(screen.getByRole("option", { name: /common.user.authRole.1/ })).toBeInTheDocument();
            expect(screen.getByRole("option", { name: /common.user.authRole.2/ })).toBeInTheDocument();
            expect(screen.getByRole("option", { name: /common.user.authRole.3/ })).toBeInTheDocument();
            expect(screen.getByRole("option", { name: /common.user.authRole.4/ })).toBeInTheDocument();
        });

        it("closes offcanvas when cancel button is clicked for new user", async () => {
            const user = userEvent.setup();
            render(
                <UserOffcanvas
                    user={null}
                    setSelectedUserId={mockSetSelectedUserId}
                    setEditable={mocksetEditable}
                    mutate={mockMutate}
                    editable={true}
                />
            );

            const cancelButton = screen.getByText("common.actions.cancel");
            await user.click(cancelButton);

            expect(mocksetEditable).toHaveBeenCalledWith(false);
            expect(mockSetSelectedUserId).toHaveBeenCalledWith(null);
        });

        it("stays open when cancel button is clicked for existing user", async () => {
            const user = userEvent.setup();
            render(
                <UserOffcanvas
                    user={mockUser}
                    setSelectedUserId={mockSetSelectedUserId}
                    setEditable={mocksetEditable}
                    mutate={mockMutate}
                    editable={true}
                />
            );

            const cancelButton = screen.getByText("common.actions.cancel");
            await user.click(cancelButton);

            expect(mockSetSelectedUserId).toHaveBeenCalledTimes(0);
            expect(mocksetEditable).toHaveBeenCalledWith(false);
        });
    });

    describe("SA handling", () => {
        describe("createUser", () => {
            const fillCreateForm = async (user: ReturnType<typeof userEvent.setup>) => {
                await user.type(screen.getByRole("textbox", { name: /label.name/ }), "Jane Doe");
                await user.type(screen.getByRole("textbox", { name: /label.username/ }), "janedoe");
                await user.type(screen.getByRole("textbox", { name: /label.email/ }), "jane.doe@example.com");
                await user.selectOptions(screen.getByRole("combobox", { name: /label.role/ }), "common.user.authRole.2");
            };

            const expectedCreatePayload: UserFormInput = {
                name: "Jane Doe",
                username: "janedoe",
                email: "jane.doe@example.com",
                role: AuthRole.inspector,
                active: true,
            };

            it("calls createUser with correct data", async () => {
                const user = userEvent.setup();
                render(
                    <UserOffcanvas
                        editable={true}
                        user={null}
                        setSelectedUserId={mockSetSelectedUserId}
                        setEditable={mocksetEditable}
                        mutate={mockMutate}
                    />
                );

                await fillCreateForm(user);
                await user.click(screen.getByRole("button", { name: /actions.create/ }));

                await waitFor(() => {
                    expect(mockCreateUser).toHaveBeenCalledWith(expectedCreatePayload);
                });
            });

            it("on success: closes offcanvas, mutates, shows success toast, and opens temp password modal", async () => {
                mockCreateUser.mockResolvedValue({ success: true as const, tempPassword: "abc-defg" });
                const user = userEvent.setup();
                render(
                    <UserOffcanvas
                        editable={true}
                        user={null}
                        setSelectedUserId={mockSetSelectedUserId}
                        setEditable={mocksetEditable}
                        mutate={mockMutate}
                    />
                );

                await fillCreateForm(user);
                await user.click(screen.getByRole("button", { name: /actions.create/ }));

                await waitFor(() => {
                    expect(mockSetSelectedUserId).toHaveBeenCalledWith(null);
                    expect(mockMutate).toHaveBeenCalled();
                    expect(mockShowMessageModal).toHaveBeenCalledWith(
                        "admin.user.success.passwordReset",
                        expect.anything(),
                        expect.arrayContaining([expect.objectContaining({ testId: "btn_close" })]),
                        "message",
                    );
                });
            });

            it("handles unexpected exception", async () => {
                mockCreateUser.mockRejectedValue(new Error("Unexpected error"));
                const user = userEvent.setup();
                render(
                    <UserOffcanvas
                        editable={true}
                        user={null}
                        setSelectedUserId={mockSetSelectedUserId}
                        setEditable={mocksetEditable}
                        mutate={mockMutate}
                    />
                );

                await fillCreateForm(user);
                await user.click(screen.getByRole("button", { name: /actions.create/ }));

                await waitFor(() => {
                    expect(mockCreateUser).toHaveBeenCalled();
                    expect(toast.error).toHaveBeenCalledWith("admin.user.error.create");
                    expect(mocksetEditable).not.toHaveBeenCalled();
                    expect(mockSetSelectedUserId).not.toHaveBeenCalledWith(null);
                    expect(mockMutate).not.toHaveBeenCalled();
                });
            });

            it("handles username duplication error", async () => {
                mockCreateUser.mockResolvedValue({
                    error: { message: "user.username.duplication", formElement: "username" },
                });
                const user = userEvent.setup();
                render(
                    <UserOffcanvas
                        editable={true}
                        user={null}
                        setSelectedUserId={mockSetSelectedUserId}
                        setEditable={mocksetEditable}
                        mutate={mockMutate}
                    />
                );

                await fillCreateForm(user);
                await user.click(screen.getByRole("button", { name: /actions.create/ }));

                await waitFor(() => {
                    expect(mockCreateUser).toHaveBeenCalled();
                    expect(screen.getByRole("alert", { name: "error message username" })).toHaveTextContent("user.username.duplication");
                    expect(screen.getByRole("textbox", { name: /label.username/ })).toHaveClass("is-invalid");
                    expect(mocksetEditable).not.toHaveBeenCalled();
                    expect(mockSetSelectedUserId).not.toHaveBeenCalledWith(null);
                    expect(mockMutate).not.toHaveBeenCalled();
                });
            });

            it("handles email duplication error", async () => {
                mockCreateUser.mockResolvedValue({
                    error: { message: "user.email.duplication", formElement: "email" },
                });
                const user = userEvent.setup();
                render(
                    <UserOffcanvas
                        editable={true}
                        user={null}
                        setSelectedUserId={mockSetSelectedUserId}
                        setEditable={mocksetEditable}
                        mutate={mockMutate}
                    />
                );

                await fillCreateForm(user);
                await user.click(screen.getByRole("button", { name: /actions.create/ }));

                await waitFor(() => {
                    expect(mockCreateUser).toHaveBeenCalled();
                    expect(screen.getByRole("alert", { name: "error message email" })).toHaveTextContent("user.email.duplication");
                    expect(screen.getByRole("textbox", { name: /label.email/ })).toHaveClass("is-invalid");
                    expect(mocksetEditable).not.toHaveBeenCalled();
                    expect(mockSetSelectedUserId).not.toHaveBeenCalledWith(null);
                    expect(mockMutate).not.toHaveBeenCalled();
                });
            });
        });

        describe("updateUser", () => {
            const changeFormValues = async (user: ReturnType<typeof userEvent.setup>) => {
                const nameInput = screen.getByRole("textbox", { name: /label.name/ });
                const emailInput = screen.getByRole("textbox", { name: /label.email/ });
                const roleSelect = screen.getByRole("combobox", { name: /label.role/ });
                await user.clear(nameInput);
                await user.type(nameInput, "John Smith");
                await user.clear(emailInput);
                await user.type(emailInput, "john.smith@example.com");
                await user.selectOptions(roleSelect, "common.user.authRole.4");
            };

            it("calls updateUser with correct data", async () => {
                const user = userEvent.setup();
                mockUpdateUser.mockResolvedValue("success");
                render(
                    <UserOffcanvas
                        editable={true}
                        user={mockUser}
                        setSelectedUserId={mockSetSelectedUserId}
                        setEditable={mocksetEditable}
                        mutate={mockMutate}
                    />
                );

                await changeFormValues(user);
                await user.click(screen.getByRole("button", { name: /actions.save/ }));
                await setTimeout(2000);

                await waitFor(() => {
                    expect(mockUpdateUser).toHaveBeenCalledWith({
                        ...mockUser,
                        name: "John Smith",
                        email: "john.smith@example.com",
                        role: AuthRole.admin,
                    });
                });
            });

            it("handles unexpected exception", async () => {
                mockUpdateUser.mockRejectedValue(new Error("Unexpected error"));
                const user = userEvent.setup();
                render(
                    <UserOffcanvas
                        editable={true}
                        user={mockUser}
                        setSelectedUserId={mockSetSelectedUserId}
                        setEditable={mocksetEditable}
                        mutate={mockMutate}
                    />
                );

                await user.click(screen.getByRole("button", { name: /actions.save/ }));

                await waitFor(() => {
                    expect(mockUpdateUser).toHaveBeenCalled();
                    expect(toast.error).toHaveBeenCalledWith("admin.user.error.save");
                    expect(mocksetEditable).not.toHaveBeenCalled();
                    expect(mockMutate).not.toHaveBeenCalled();
                });
            });

            it("handles username duplication error", async () => {
                mockUpdateUser.mockResolvedValue({
                    error: { message: "user.username.duplication", formElement: "username" },
                });
                const user = userEvent.setup();
                render(
                    <UserOffcanvas
                        editable={true}
                        user={mockUser}
                        setSelectedUserId={mockSetSelectedUserId}
                        setEditable={mocksetEditable}
                        mutate={mockMutate}
                    />
                );

                await user.click(screen.getByRole("button", { name: /actions.save/ }));

                await waitFor(() => {
                    expect(mockUpdateUser).toHaveBeenCalled();
                    expect(screen.getByRole("alert", { name: "error message username" })).toHaveTextContent("user.username.duplication");
                    expect(screen.getByRole("textbox", { name: /label.username/ })).toHaveClass("is-invalid");
                    expect(mocksetEditable).not.toHaveBeenCalled();
                    expect(mockMutate).not.toHaveBeenCalled();
                });
            });

            it("handles email duplication error", async () => {
                mockUpdateUser.mockResolvedValue({
                    error: { message: "user.email.duplication", formElement: "email" },
                });
                const user = userEvent.setup();
                render(
                    <UserOffcanvas
                        editable={true}
                        user={mockUser}
                        setSelectedUserId={mockSetSelectedUserId}
                        setEditable={mocksetEditable}
                        mutate={mockMutate}
                    />
                );

                await user.click(screen.getByRole("button", { name: /actions.save/ }));

                await waitFor(() => {
                    expect(mockUpdateUser).toHaveBeenCalled();
                    expect(screen.getByRole("alert", { name: "error message email" })).toHaveTextContent("user.email.duplication");
                    expect(screen.getByRole("textbox", { name: /label.email/ })).toHaveClass("is-invalid");
                    expect(mocksetEditable).not.toHaveBeenCalled();
                    expect(mockMutate).not.toHaveBeenCalled();
                });
            });
        });

        describe("deleteUser", () => {
            it("calls deleteUser with correct data and handles success", async () => {
                const user = userEvent.setup();
                render(
                    <UserOffcanvas
                        editable={false}
                        user={mockUser}
                        setSelectedUserId={mockSetSelectedUserId}
                        setEditable={mocksetEditable}
                        mutate={mockMutate}
                    />
                );

                await user.click(screen.getByRole("button", { name: "common.actions.delete" }));
                expect(mockDangerConfirmationModal).toHaveBeenCalled();

                await (mockDangerConfirmationModal as unknown as Mock).mock.calls[0][0].dangerOption.function();

                await waitFor(() => {
                    expect(mockDeleteUser).toHaveBeenCalledWith({ id: mockUser.id });
                    expect(mockSetSelectedUserId).toHaveBeenCalledWith(null);
                    expect(mockMutate).toHaveBeenCalled();
                    expect(toast.success).toHaveBeenCalledWith("admin.user.success.deleted");
                });
            });

            it("handles unexpected exception", async () => {
                mockDeleteUser.mockRejectedValue(new Error("Unexpected error"));
                const user = userEvent.setup();
                render(
                    <UserOffcanvas
                        editable={false}
                        user={mockUser}
                        setSelectedUserId={mockSetSelectedUserId}
                        setEditable={mocksetEditable}
                        mutate={mockMutate}
                    />
                );

                await user.click(screen.getByRole("button", { name: "common.actions.delete" }));
                expect(mockDangerConfirmationModal).toHaveBeenCalled();

                await (mockDangerConfirmationModal as unknown as Mock).mock.calls[0][0].dangerOption.function();

                await waitFor(() => {
                    expect(mockDeleteUser).toHaveBeenCalled();
                    expect(toast.error).toHaveBeenCalledWith("admin.user.error.delete");
                    expect(mockSetSelectedUserId).not.toHaveBeenCalledWith(null);
                    expect(mockMutate).not.toHaveBeenCalled();
                });
            });
        });

        describe("adminTriggerPasswordReset", () => {
            it("calls adminTriggerPasswordReset with correct user id on confirm", async () => {
                const user = userEvent.setup();
                render(
                    <UserOffcanvas
                        editable={false}
                        user={mockUser}
                        setSelectedUserId={mockSetSelectedUserId}
                        setEditable={mocksetEditable}
                        mutate={mockMutate}
                    />
                );

                await user.click(screen.getByRole("button", { name: /resetPassword/ }));
                expect(mockSimpleYesNoModal).toHaveBeenCalled();

                await (mockSimpleYesNoModal as unknown as Mock).mock.calls[0][0].primaryFunction();

                await waitFor(() => {
                    expect(mockAdminTriggerPasswordReset).toHaveBeenCalledWith({ id: mockUser.id });
                });
            });

            it("shows temp password display on successful reset", async () => {
                mockAdminTriggerPasswordReset.mockResolvedValue({ success: true as const, tempPassword: 'aB3k-mP7x2' });
                const user = userEvent.setup();
                render(
                    <UserOffcanvas
                        editable={false}
                        user={mockUser}
                        setSelectedUserId={mockSetSelectedUserId}
                        setEditable={mocksetEditable}
                        mutate={mockMutate}
                    />
                );

                await user.click(screen.getByRole("button", { name: /resetPassword/ }));
                await (mockSimpleYesNoModal as unknown as Mock).mock.calls[0][0].primaryFunction();

                await waitFor(() => {
                    expect(mockShowMessageModal).toHaveBeenCalledWith(
                        "admin.user.success.passwordReset",
                        expect.anything(),
                        expect.arrayContaining([expect.objectContaining({ type: 'primary' })]),
                        'message',
                    );
                });
            });

            it("shows error state when reset fails", async () => {
                mockAdminTriggerPasswordReset.mockRejectedValue(new Error("Reset failed"));
                const user = userEvent.setup();
                render(
                    <UserOffcanvas
                        editable={false}
                        user={mockUser}
                        setSelectedUserId={mockSetSelectedUserId}
                        setEditable={mocksetEditable}
                        mutate={mockMutate}
                    />
                );

                await user.click(screen.getByRole("button", { name: /resetPassword/ }));
                await (mockSimpleYesNoModal as unknown as Mock).mock.calls[0][0].primaryFunction();

                await waitFor(() => {
                    expect(mockSimpleErrorModal).toHaveBeenCalledWith(
                        expect.objectContaining({ header: "admin.user.error.passwordReset" })
                    );
                });
            });
        });
    });

    describe("adminLogoutUserEverywhere", () => {
        const renderOffcanvas = (currentUserId?: string) => render(
            <UserOffcanvas
                editable={false}
                user={mockUser}
                setSelectedUserId={mockSetSelectedUserId}
                setEditable={mocksetEditable}
                mutate={mockMutate}
                currentUserId={currentUserId}
            />
        );

        it("asks for confirmation before logging the user out", async () => {
            const user = userEvent.setup();
            renderOffcanvas("admin-1");

            await user.click(screen.getByTestId("btn_logoutEverywhere"));

            expect(mockSimpleWarningModal).toHaveBeenCalledWith(expect.objectContaining({
                header: "admin.user.actions.logoutEverywhere",
            }));
            expect(mockAdminLogoutUserEverywhere).not.toHaveBeenCalled();
        });

        it("calls adminLogoutUserEverywhere with the user id on confirm and shows a success toast", async () => {
            mockAdminLogoutUserEverywhere.mockResolvedValue(undefined);
            const user = userEvent.setup();
            renderOffcanvas("admin-1");

            await user.click(screen.getByTestId("btn_logoutEverywhere"));
            await (mockSimpleWarningModal as unknown as Mock).mock.calls[0][0].primaryFunction();

            expect(mockAdminLogoutUserEverywhere).toHaveBeenCalledWith({ userId: mockUser.id });
            expect(toast.success).toHaveBeenCalledWith("admin.user.success.loggedOutEverywhere");
        });

        it("shows an error modal when the action fails", async () => {
            mockAdminLogoutUserEverywhere.mockRejectedValue(new Error("failed"));
            const user = userEvent.setup();
            renderOffcanvas("admin-1");

            await user.click(screen.getByTestId("btn_logoutEverywhere"));
            await (mockSimpleWarningModal as unknown as Mock).mock.calls[0][0].primaryFunction();

            expect(mockSimpleErrorModal).toHaveBeenCalledWith(
                expect.objectContaining({ header: "admin.user.error.logoutEverywhere" })
            );
        });

        it("is disabled with an info tooltip for the admin's own user", async () => {
            const user = userEvent.setup();
            renderOffcanvas(mockUser.id);

            const button = screen.getByTestId("btn_logoutEverywhere");
            expect(button).toBeDisabled();

            await user.hover(screen.getByTestId("div_logoutEverywhere_ownUser"));
            expect(await screen.findByText("admin.user.actions.logoutEverywhere.ownUser")).toBeInTheDocument();
            expect(mockSimpleWarningModal).not.toHaveBeenCalled();
        });
    });

    describe("MFA section", () => {
        const renderOffcanvas = (props: Partial<ComponentProps<typeof UserOffcanvas>> = {}) => render(
            <UserOffcanvas
                editable={false}
                user={mockUser}
                setSelectedUserId={mockSetSelectedUserId}
                setEditable={mocksetEditable}
                mutate={mockMutate}
                currentUserId="admin-1"
                {...props}
            />
        );

        it("is shown for another user", () => {
            renderOffcanvas();
            expect(screen.getByTestId("section_userMfa")).toHaveTextContent(mockUser.id);
        });

        it.each([
            ["the admin's own user", { currentUserId: mockUser.id }],
            ["edit mode", { editable: true }],
            ["a new user", { user: null, editable: true }],
        ])("is hidden for %s", (_, props) => {
            renderOffcanvas(props);
            expect(screen.queryByTestId("section_userMfa")).not.toBeInTheDocument();
        });
    });

    describe("self-role-change guard", () => {
        const adminUser: User = {
            ...mockUser,
            id: "admin-1",
            role: AuthRole.admin,
        };

        it("disables role field when current user is editing their own record", () => {
            render(
                <UserOffcanvas
                    user={adminUser}
                    editable={true}
                    setSelectedUserId={mockSetSelectedUserId}
                    setEditable={mocksetEditable}
                    mutate={mockMutate}
                    currentUserId="admin-1"
                />
            );

            expect(screen.getByRole("combobox", { name: /label.role/ })).toBeDisabled();
            expect(screen.getByText("admin.user.role.selfChange.disabled")).toBeInTheDocument();
        });

        it("does not disable role field when editing a different user", () => {
            render(
                <UserOffcanvas
                    user={adminUser}
                    editable={true}
                    setSelectedUserId={mockSetSelectedUserId}
                    setEditable={mocksetEditable}
                    mutate={mockMutate}
                    currentUserId="other-user-id"
                />
            );

            expect(screen.getByRole("combobox", { name: /label.role/ })).toBeEnabled();
            expect(screen.queryByText("admin.user.role.selfChange.disabled")).not.toBeInTheDocument();
        });

        it("does not disable role field when no currentUserId is provided", () => {
            render(
                <UserOffcanvas
                    user={adminUser}
                    editable={true}
                    setSelectedUserId={mockSetSelectedUserId}
                    setEditable={mocksetEditable}
                    mutate={mockMutate}
                />
            );

            expect(screen.getByRole("combobox", { name: /label.role/ })).toBeEnabled();
        });

        it("surfaces user.role.selfChange error from updateUser on the role field", async () => {
            mockUpdateUser.mockResolvedValue({
                error: { message: "user.role.selfChange", formElement: "role" },
            });
            const user = userEvent.setup();
            render(
                <UserOffcanvas
                    editable={true}
                    user={mockUser}
                    setSelectedUserId={mockSetSelectedUserId}
                    setEditable={mocksetEditable}
                    mutate={mockMutate}
                />
            );

            await user.click(screen.getByRole("button", { name: /actions.save/ }));

            await waitFor(() => {
                expect(mockUpdateUser).toHaveBeenCalled();
                expect(screen.getByRole("alert", { name: "error message role" })).toHaveTextContent("user.role.selfChange");
                expect(mocksetEditable).not.toHaveBeenCalled();
                expect(mockMutate).not.toHaveBeenCalled();
            });
        });
    });
});
