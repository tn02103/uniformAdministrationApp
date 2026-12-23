import { render, screen, waitFor } from "@testing-library/react";
import { refreshTokens } from "@/lib/auth/refreshTokens";
import LoginForm from "./loginForm";

const mockOnLoginSuccess = vi.fn();

vi.mock("@/dal/auth", () => ({
    userLogin: vi.fn(),
}));
vi.mock("@/lib/auth/AuthProvider", () => ({
    useAuth: () => ({ onLoginSuccess: mockOnLoginSuccess }),
}));
vi.mock("@/lib/auth/refreshTokens", () => ({
    refreshTokens: vi.fn(),
}));
const mockRefreshTokens = vi.mocked(refreshTokens);

const organisations = [{ id: "org-1", name: "Org", acronym: "org", useBeta: false }];

describe("LoginForm refresh on the login page (#494)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("uses the shared forced refreshTokens() and completes the login on success", async () => {
        mockRefreshTokens.mockResolvedValue("refreshed");

        render(<LoginForm organisations={organisations} tryRefreshToken />);

        await waitFor(() => expect(mockOnLoginSuccess).toHaveBeenCalled());
        expect(mockRefreshTokens).toHaveBeenCalledWith({ force: true });
    });

    it("shows the login form when the refresh ends the session", async () => {
        mockRefreshTokens.mockResolvedValue("loggedOut");

        render(<LoginForm organisations={organisations} tryRefreshToken />);

        expect(await screen.findByTestId("btn_login")).toBeInTheDocument();
        expect(mockOnLoginSuccess).not.toHaveBeenCalled();
    });

    it("does not refresh without a refresh token", () => {
        render(<LoginForm organisations={organisations} />);

        expect(mockRefreshTokens).not.toHaveBeenCalled();
        expect(screen.getByTestId("btn_login")).toBeInTheDocument();
    });
});
