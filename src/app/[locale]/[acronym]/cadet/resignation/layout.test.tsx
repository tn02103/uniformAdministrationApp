import { AuthRole } from "@/lib/AuthRoles";
import { getIronSession } from "@/lib/ironSession";
import { render, screen } from "@testing-library/react";
import Layout from "./layout";

vi.mock("@/lib/ironSession", () => ({
    getIronSession: vi.fn(),
}));

async function renderLayout(role: AuthRole | undefined) {
    vi.mocked(getIronSession).mockResolvedValue(
        (role === undefined ? {} : { user: { role } }) as Awaited<ReturnType<typeof getIronSession>>
    );
    render(await Layout({ children: <div data-testid="children" /> }));
}

describe("resignation management layout", () => {
    it.each([AuthRole.materialManager, AuthRole.admin])("renders the page for role %s", async (role) => {
        await renderLayout(role);
        expect(screen.getByTestId("children")).toBeInTheDocument();
        expect(screen.queryByTestId("div_403Page")).not.toBeInTheDocument();
    });

    it.each([AuthRole.user, AuthRole.inspector])("shows the 403 page for role %s", async (role) => {
        await renderLayout(role);
        expect(screen.getByTestId("div_403Page")).toBeInTheDocument();
        expect(screen.queryByTestId("children")).not.toBeInTheDocument();
    });

    it("shows the 403 page without a session user", async () => {
        await renderLayout(undefined);
        expect(screen.getByTestId("div_403Page")).toBeInTheDocument();
    });
});
