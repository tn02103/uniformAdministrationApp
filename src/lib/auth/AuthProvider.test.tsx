import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AuthProvider, useAuth } from "./AuthProvider";
import { refreshTokens, RefreshOutcome } from "./refreshTokens";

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

vi.mock("./refreshTokens", async (importOriginal) => ({
    ...(await importOriginal<typeof import("./refreshTokens")>()),
    refreshTokens: vi.fn(),
}));
const mockRefreshTokens = vi.mocked(refreshTokens);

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

describe("AuthProvider", () => {
    beforeEach(() => {
        mockPush.mockClear();
        mockRefreshTokens.mockReset();
        mockRefreshTokens.mockResolvedValue("skipped");
    });

    it("does not refresh on mount: the interval and the activity events trigger it", () => {
        renderProvider();
        expect(mockRefreshTokens).not.toHaveBeenCalled();
    });

    it.each(["visibilitychange", "pageshow", "online"])("runs the shared refresh on %s", async (event) => {
        renderProvider();

        await act(async () => {
            (event === "visibilitychange" ? document : window).dispatchEvent(new Event(event));
        });

        expect(mockRefreshTokens).toHaveBeenCalledTimes(1);
    });

    it("redirects to login and marks the user as logged out when the refresh ends the session", async () => {
        renderProvider();
        mockRefreshTokens.mockResolvedValue("loggedOut" satisfies RefreshOutcome);

        await userEvent.click(screen.getByRole("button", { name: "refresh" }));

        expect(mockPush).toHaveBeenCalledWith("/de/login");
        expect(screen.getByTestId("authenticated")).toHaveTextContent("false");
        expect(screen.getByTestId("refresh-state")).toHaveTextContent("failed");
    });

    it("keeps the user logged in when the refresh succeeds", async () => {
        renderProvider();
        mockRefreshTokens.mockResolvedValue("refreshed" satisfies RefreshOutcome);

        await userEvent.click(screen.getByRole("button", { name: "refresh" }));

        expect(mockPush).not.toHaveBeenCalled();
        expect(screen.getByTestId("authenticated")).toHaveTextContent("true");
        expect(screen.getByTestId("refresh-state")).toHaveTextContent("success");
    });

    it("goes to login when another tab broadcasts LOGOUT", async () => {
        renderProvider();
        const otherTab = new BroadcastChannel("uniform-auth-sync");

        otherTab.postMessage({ type: "LOGOUT" });

        await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/de/login"));
        expect(screen.getByTestId("authenticated")).toHaveTextContent("false");
        otherTab.close();
    });
});
