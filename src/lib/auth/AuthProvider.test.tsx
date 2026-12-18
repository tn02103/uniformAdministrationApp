import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AuthProvider, useAuth } from "./AuthProvider";

const mockPush = vi.fn();

vi.mock("next/navigation", () => ({
    usePathname: () => "/de/app/cadet",
    useParams: () => ({ locale: "de", acronym: "test" }),
    useRouter: () => ({ push: mockPush }),
}));

vi.mock("@/dal/auth", () => ({
    userLogout: vi.fn(),
}));

vi.mock("swr", () => ({
    mutate: vi.fn(),
}));

vi.mock("./RefreshLockManager", () => ({
    RefreshLockManager: {
        getInstance: () => ({
            acquireLock: vi.fn().mockResolvedValue("process-id"),
            releaseLock: vi.fn().mockReturnValue(true),
        }),
    },
}));

const AuthStateConsumer = () => {
    const { refreshToken, isAuthenticated, lastAccessTokenRefresh } = useAuth();
    return (
        <div>
            <button onClick={() => refreshToken()}>refresh</button>
            <span data-testid="authenticated">{String(isAuthenticated)}</span>
            <span data-testid="refresh-state">{lastAccessTokenRefresh.state}</span>
        </div>
    );
};

const renderProvider = () => render(
    <AuthProvider>
        <AuthStateConsumer />
    </AuthProvider>
);

const mockRefreshResponse = (status: number) => {
    vi.mocked(global.fetch).mockResolvedValue(
        new Response(JSON.stringify({ message: "" }), { status })
    );
};

describe("AuthProvider refreshToken", () => {
    beforeEach(() => {
        global.fetch = vi.fn();
        mockPush.mockClear();
    });

    it("redirects to login and marks the user as logged out when the refresh returns 401", async () => {
        mockRefreshResponse(401);
        renderProvider();

        await userEvent.click(screen.getByRole("button", { name: "refresh" }));

        expect(global.fetch).toHaveBeenCalledWith("/api/auth/refresh", expect.objectContaining({ method: "POST" }));
        expect(mockPush).toHaveBeenCalledWith("/de/login");
        expect(screen.getByTestId("authenticated")).toHaveTextContent("false");
        expect(screen.getByTestId("refresh-state")).toHaveTextContent("failed");
    });

    it.each([429, 500])(
        "does not redirect to login when the refresh returns %i (session cookie still exists, login page would send the user back)",
        async (status) => {
            mockRefreshResponse(status);
            renderProvider();

            await userEvent.click(screen.getByRole("button", { name: "refresh" }));

            expect(global.fetch).toHaveBeenCalled();
            expect(mockPush).not.toHaveBeenCalled();
            expect(screen.getByTestId("authenticated")).toHaveTextContent("true");
            expect(screen.getByTestId("refresh-state")).toHaveTextContent("failed");
        }
    );

    it("keeps the user logged in when the refresh succeeds", async () => {
        mockRefreshResponse(200);
        renderProvider();

        await userEvent.click(screen.getByRole("button", { name: "refresh" }));

        expect(mockPush).not.toHaveBeenCalled();
        expect(screen.getByTestId("authenticated")).toHaveTextContent("true");
        expect(screen.getByTestId("refresh-state")).toHaveTextContent("success");
    });
});
