import { AuthRole } from "@/lib/AuthRoles";
import { NavbarLinkConfig } from "./SidebarConfig";
import { NavbarGroup, NavbarLink } from "./SidebarTypes";

type FlatLink = Omit<NavbarLink, "icon"> & { id: string };

const flatLinks: FlatLink[] = NavbarLinkConfig.flatMap((item) =>
    "links" in item
        ? (item as NavbarGroup).links.map((link) => ({ ...link, id: `${item.key}.${link.key}` }))
        : [{ ...(item as NavbarLink), id: item.key }]
);
const getLink = (id: string) => flatLinks.find((link) => link.id === id)!;

describe("SidebarConfig", () => {
    describe("required roles match the access rules of the linked pages", () => {
        it.each([
            ["members.overview", AuthRole.user],
            ["members.create", AuthRole.inspector],
            ["members.resignation", AuthRole.materialManager],
            ["uniform.overview", AuthRole.user],
            ["uniform.create", AuthRole.inspector],
            ["uniform.storage", AuthRole.user],
            ["inspection.inspection", AuthRole.inspector],
            ["inspection.deficiencyType", AuthRole.materialManager],
            ["admin.uniform", AuthRole.materialManager],
            ["admin.uniformSizes", AuthRole.materialManager],
            ["admin.material", AuthRole.materialManager],
            ["admin.user", AuthRole.admin],
            ["admin.orgSettings", AuthRole.admin],
            ["dashboard", AuthRole.materialManager],
            ["redirects", AuthRole.admin],
        ])("%s requires role %s", (id, role) => {
            expect(getLink(id).requiredRole).toBe(role);
        });

        it("contains no links that are not checked above", () => {
            expect(flatLinks).toHaveLength(15);
        });

        it("never requires a lower role for a group than for its least restricted link", () => {
            NavbarLinkConfig.filter((item): item is NavbarGroup => "links" in item).forEach((group) => {
                const minLinkRole = Math.min(...group.links.map((link) => link.requiredRole));
                expect(group.requiredRole).toBeLessThanOrEqual(minLinkRole);
            });
        });
    });

    describe("isRoute marks exactly one link as active", () => {
        it.each([
            ["/de/app/cadet", "members.overview"],
            ["/de/app/cadet/", "members.overview"],
            ["/de/app/cadet/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "members.overview"],
            ["/de/app/cadet/new", "members.create"],
            ["/de/app/cadet/resignation", "members.resignation"],
            ["/en/app/cadet/resignation", "members.resignation"],
            ["/de/app/uniform/list", "uniform.overview"],
            ["/de/app/uniform/list/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", "uniform.overview"],
            ["/de/app/uniform/new", "uniform.create"],
            ["/de/app/uniform/storage", "uniform.storage"],
            ["/de/app/inspection", "inspection.inspection"],
            ["/de/app/inspection/deficiencyType", "inspection.deficiencyType"],
            ["/de/app/admin/uniform", "admin.uniform"],
            ["/de/app/admin/uniform/sizes", "admin.uniformSizes"],
            ["/de/app/admin/material", "admin.material"],
            ["/de/app/admin/user", "admin.user"],
            ["/de/app/admin/settings", "admin.orgSettings"],
            ["/de/app/dashboard", "dashboard"],
            ["/de/app/redirects", "redirects"],
        ])("%s → %s", (pathname, expectedId) => {
            const activeIds = flatLinks.filter((link) => link.isRoute(pathname)).map((link) => link.id);
            expect(activeIds).toEqual([expectedId]);
        });

        it.each([
            "/de/app/uniform",
            "/de/app/admin",
            "/de/login",
        ])("%s does not mark any link as active", (pathname) => {
            expect(flatLinks.filter((link) => link.isRoute(pathname)).map((link) => link.id)).toEqual([]);
        });
    });
});
