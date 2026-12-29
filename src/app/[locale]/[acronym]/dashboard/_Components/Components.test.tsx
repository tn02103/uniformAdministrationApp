import { UniformType } from "@/types/globalUniformTypes";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";

import { TypeSelect } from "./Components";

vi.mock("next/navigation", () => ({
    useParams: vi.fn(),
    usePathname: vi.fn(),
    useRouter: vi.fn(),
    useSearchParams: vi.fn(),
}));
vi.mock("@/dal/charts/UniformCount.exports", () => ({
    exportUniformCount: vi.fn(),
}));

const uniformTypeList = [
    { id: "type-1", name: "Shirt", usingSizes: true },
    { id: "type-2", name: "Trousers", usingSizes: true },
    { id: "type-3", name: "Badge", usingSizes: false },
] as UniformType[];

describe("TypeSelect", () => {
    const user = userEvent.setup();
    const replace = vi.fn();

    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(useParams).mockReturnValue({ locale: "de", acronym: "app" });
        vi.mocked(usePathname).mockReturnValue("/de/app/dashboard");
        vi.mocked(useRouter).mockReturnValue({ replace } as unknown as ReturnType<typeof useRouter>);
        vi.mocked(useSearchParams).mockReturnValue(
            new URLSearchParams("foo=bar&selectedTypeId=type-1") as unknown as ReturnType<typeof useSearchParams>
        );
    });

    it("stays on the dashboard page when the uniform type is changed (#829)", async () => {
        render(<TypeSelect initialValue="type-1" uniformTypeList={uniformTypeList} paramName="selectedTypeId" />);

        await user.selectOptions(screen.getByRole("combobox"), "Trousers");

        expect(replace).toHaveBeenCalledTimes(1);
        expect(replace).toHaveBeenCalledWith("/de/app/dashboard?foo=bar&selectedTypeId=type-2", { scroll: false });
        expect(screen.getByRole("combobox")).toHaveValue("type-2");
    });

    it("only offers uniform types that use sizes", () => {
        render(<TypeSelect initialValue="type-1" uniformTypeList={uniformTypeList} paramName="selectedTypeId" />);

        expect(screen.getAllByRole("option").map(option => option.textContent)).toEqual(["Shirt", "Trousers"]);
    });
});
