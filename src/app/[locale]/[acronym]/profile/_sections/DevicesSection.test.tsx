import React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Mock } from "vitest";
import { useModal } from "@/components/modals/modalProvider";
import { toast } from "react-toastify";
import { DevicesSection } from "./DevicesSection";
import type { OwnProfileData } from "@/dataFetcher/profile";

const mockLogoutOtherDevices = vi.hoisted(() => vi.fn());
const mockRenameDevice = vi.hoisted(() => vi.fn());
const mockRemoveDevice = vi.hoisted(() => vi.fn());
vi.mock("@/dal/auth", () => ({
    userLogoutOtherDevices: mockLogoutOtherDevices,
    renameDevice: mockRenameDevice,
    removeDevice: mockRemoveDevice,
}));
const mockMutate = vi.fn();

const { simpleWarningModal: mockSimpleWarningModal } = vi.mocked(useModal)();

type Device = OwnProfileData["devices"][number];

const makeDevice = (overrides: Partial<Device> = {}): Device => ({
    id: "device-1",
    name: "My Laptop",
    createdAt: new Date("2024-06-01"),
    lastUsedAt: new Date("2024-11-20"),
    lastIpAddress: "192.168.1.100",
    valid: true,
    isCurrent: false,
    ...overrides,
});

describe("DevicesSection", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    describe("rendering with devices", () => {
        it("renders the section with data-testid", () => {
            render(<DevicesSection devices={[makeDevice()]} mutate={mockMutate} />);
            expect(screen.getByTestId("section-devices")).toBeInTheDocument();
        });

        it("renders a device name", () => {
            render(<DevicesSection devices={[makeDevice({ name: "Work Desktop" })]} mutate={mockMutate} />);
            expect(screen.getByText("Work Desktop")).toBeInTheDocument();
        });

        it("renders multiple devices", () => {
            const devices = [
                makeDevice({ id: "d-1", name: "Laptop" }),
                makeDevice({ id: "d-2", name: "Phone" }),
            ];
            render(<DevicesSection devices={devices} mutate={mockMutate} />);
            expect(screen.getByText("Laptop")).toBeInTheDocument();
            expect(screen.getByText("Phone")).toBeInTheDocument();
        });

        it("renders createdAt date for a device", () => {
            render(<DevicesSection devices={[makeDevice({ createdAt: new Date("2024-06-01") })]} mutate={mockMutate} />);
            expect(screen.getByText(new RegExp(new Date("2024-06-01").toLocaleDateString()))).toBeInTheDocument();
        });

        it("renders lastUsedAt date when provided", () => {
            render(<DevicesSection devices={[makeDevice({ lastUsedAt: new Date("2024-11-20") })]} mutate={mockMutate} />);
            expect(screen.getByText(new RegExp(new Date("2024-11-20").toLocaleDateString()))).toBeInTheDocument();
        });

        it("renders the last IP address", () => {
            render(<DevicesSection devices={[makeDevice({ lastIpAddress: "10.0.0.7" })]} mutate={mockMutate} />);
            expect(screen.getByText(/10\.0\.0\.7/)).toBeInTheDocument();
        });

        it("marks only the current device", () => {
            const devices = [makeDevice({ id: "d-1", isCurrent: true }), makeDevice({ id: "d-2" })];
            render(<DevicesSection devices={devices} mutate={mockMutate} />);
            expect(within(screen.getByTestId("device_d-1")).getByText("profile.devices.currentDevice")).toBeInTheDocument();
            expect(within(screen.getByTestId("device_d-2")).queryByText("profile.devices.currentDevice")).toBeNull();
        });

        it("renders inactive badge for invalid device", () => {
            render(<DevicesSection devices={[makeDevice({ valid: false })]} mutate={mockMutate} />);
            expect(screen.getByText("profile.devices.inactive")).toBeInTheDocument();
        });

        it("does not render inactive badge for valid device", () => {
            render(<DevicesSection devices={[makeDevice({ valid: true })]} mutate={mockMutate} />);
            expect(screen.queryByText("profile.devices.inactive")).toBeNull();
        });
    });

    describe("empty state", () => {
        it("renders the no-devices message when devices list is empty", () => {
            render(<DevicesSection devices={[]} mutate={mockMutate} />);
            expect(screen.getByText("profile.devices.noDevices")).toBeInTheDocument();
        });

        it("does not render a list when devices is empty", () => {
            render(<DevicesSection devices={[]} mutate={mockMutate} />);
            expect(screen.queryByRole("list")).toBeNull();
        });
    });

    describe("rename", () => {
        const rename = async (name: string) => {
            await userEvent.click(screen.getByRole("button", { name: "edit" }));
            const input = screen.getByRole("textbox", { name: "profile.devices.name" });
            await userEvent.clear(input);
            if (name) await userEvent.type(input, name);
            await userEvent.click(screen.getByRole("button", { name: "save changes" }));
        };

        it("saves the new name and refreshes the profile", async () => {
            mockRenameDevice.mockResolvedValue(undefined);
            render(<DevicesSection devices={[makeDevice()]} mutate={mockMutate} />);
            await rename("Work Laptop");

            expect(mockRenameDevice).toHaveBeenCalledWith({ deviceId: "device-1", name: "Work Laptop" });
            await waitFor(() => expect(mockMutate).toHaveBeenCalledTimes(1));
            expect(toast.error).not.toHaveBeenCalled();
        });

        it("does not save an empty name", async () => {
            render(<DevicesSection devices={[makeDevice()]} mutate={mockMutate} />);
            await rename("");

            expect(await screen.findByText("string.required")).toBeInTheDocument();
            expect(mockRenameDevice).not.toHaveBeenCalled();
        });

        it("shows an error toast when renaming fails", async () => {
            mockRenameDevice.mockRejectedValue(new Error("failed"));
            vi.spyOn(console, "error").mockImplementation(() => {});
            render(<DevicesSection devices={[makeDevice()]} mutate={mockMutate} />);
            await rename("Work Laptop");

            await waitFor(() => expect(toast.error).toHaveBeenCalledWith("profile.devices.renameFailed"));
        });
    });

    describe("remove", () => {
        const removeButton = () => screen.queryByRole("button", { name: /common\.actions\.delete/ });
        const confirm = () => (mockSimpleWarningModal as unknown as Mock).mock.calls[0][0].primaryFunction();

        it("removes the device only after the confirmation", async () => {
            mockRemoveDevice.mockResolvedValue(undefined);
            render(<DevicesSection devices={[makeDevice()]} mutate={mockMutate} />);
            await userEvent.click(removeButton()!);

            expect(mockSimpleWarningModal).toHaveBeenCalledWith(expect.objectContaining({
                header: "profile.devices.removeConfirm.header",
            }));
            expect(mockRemoveDevice).not.toHaveBeenCalled();

            await confirm();

            expect(mockRemoveDevice).toHaveBeenCalledWith({ deviceId: "device-1" });
            expect(toast.success).toHaveBeenCalledWith("profile.devices.removeSuccess");
            expect(mockMutate).toHaveBeenCalledTimes(1);
        });

        it("shows an error toast when removing fails", async () => {
            mockRemoveDevice.mockRejectedValue(new Error("failed"));
            vi.spyOn(console, "error").mockImplementation(() => {});
            render(<DevicesSection devices={[makeDevice()]} mutate={mockMutate} />);
            await userEvent.click(removeButton()!);
            await confirm();

            expect(toast.success).not.toHaveBeenCalled();
            expect(toast.error).toHaveBeenCalledWith("profile.devices.removeFailed");
        });

        it("has no remove button for the current device", () => {
            render(<DevicesSection devices={[makeDevice({ isCurrent: true })]} mutate={mockMutate} />);
            expect(removeButton()).toBeNull();
            expect(screen.getByRole("button", { name: "edit" })).toBeInTheDocument();
        });

        it("has no actions for a removed device", () => {
            render(<DevicesSection devices={[makeDevice({ valid: false })]} mutate={mockMutate} />);
            expect(removeButton()).toBeNull();
            expect(screen.queryByRole("button", { name: "edit" })).toBeNull();
        });
    });

    describe("logoutOthers button", () => {
        const getButton = () => screen.getByRole("button", { name: "profile.devices.logoutOthers" });

        it("renders an enabled logoutOthers button", () => {
            render(<DevicesSection devices={[makeDevice()]} mutate={mockMutate} />);
            expect(getButton()).toBeEnabled();
        });

        it("asks for confirmation and does not log out before it is confirmed", async () => {
            render(<DevicesSection devices={[makeDevice()]} mutate={mockMutate} />);
            await userEvent.click(getButton());

            expect(mockSimpleWarningModal).toHaveBeenCalledWith(expect.objectContaining({
                header: "profile.devices.logoutOthersConfirm.header",
                message: "profile.devices.logoutOthersConfirm.message",
            }));
            expect(mockLogoutOtherDevices).not.toHaveBeenCalled();
        });

        it("logs out the other devices and shows a success toast when confirmed", async () => {
            mockLogoutOtherDevices.mockResolvedValue(undefined);
            render(<DevicesSection devices={[makeDevice()]} mutate={mockMutate} />);
            await userEvent.click(getButton());

            await (mockSimpleWarningModal as unknown as Mock).mock.calls[0][0].primaryFunction();

            expect(mockLogoutOtherDevices).toHaveBeenCalledTimes(1);
            expect(toast.success).toHaveBeenCalledWith("profile.devices.logoutOthersSuccess");
            expect(toast.error).not.toHaveBeenCalled();
        });

        it("shows an error toast when the logout fails", async () => {
            mockLogoutOtherDevices.mockRejectedValue(new Error("failed"));
            vi.spyOn(console, "error").mockImplementation(() => {});
            render(<DevicesSection devices={[makeDevice()]} mutate={mockMutate} />);
            await userEvent.click(getButton());

            await (mockSimpleWarningModal as unknown as Mock).mock.calls[0][0].primaryFunction();

            expect(toast.success).not.toHaveBeenCalled();
            expect(toast.error).toHaveBeenCalledWith("profile.devices.logoutOthersFailed");
        });
    });
});
