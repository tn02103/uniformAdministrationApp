import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { staticData, wrongOrganisation } from "../../../vitest/setup-dal-integration";
import { runServerActionTest } from "../_helper/testHelper";
import { updateUser } from "./update";

describe("<User> updateUser", () => {
    beforeAll(async () => {
        global.__ROLE__ = AuthRole.admin;
        await staticData.cleanup.user();
    });

    afterEach(async () => {
        await staticData.cleanup.user();
    });

    afterAll(() => {
        delete global.__ROLE__;
    });

    it("should update user fields including username and email in the database", async () => {
        const id = staticData.ids.userIds[3]; // role 1, active user

        const { success } = await runServerActionTest(
            updateUser({
                id,
                username: "updtdus1",
                email: "updated@example.com",
                name: "Updated Name",
                role: AuthRole.inspector,
                active: false,
            })
        );
        expect(success).toBe(true);

        const updated = await prisma.user.findUnique({ where: { id } });
        expect(updated?.username).toBe("updtdus1");
        expect(updated?.email).toBe("updated@example.com");
        expect(updated?.name).toBe("Updated Name");
        expect(updated?.role).toBe(AuthRole.inspector);
        expect(updated?.active).toBe(false);
        expect(updated?.failedLoginCount).toBe(0);
    });

    it("should not allow cross-org user updates", async () => {
        const wrongOrgUserId = wrongOrganisation.ids.userIds[0];
        global.__ROLE__ = AuthRole.admin;

        const { success } = await runServerActionTest(
            updateUser({
                id: wrongOrgUserId,
                username: "hacked12",
                email: "hacked@example.com",
                name: "Hacked User",
                role: AuthRole.admin,
                active: true,
            })
        );

        // Should fail because user doesn't exist in caller's org
        expect(success).toBe(false);

        // Verify no change was made
        const userAfter = await prisma.user.findUnique({ where: { id: wrongOrgUserId } });
        expect(userAfter?.username).not.toBe("hacked12");
        expect(userAfter?.email).not.toBe("hacked@example.com");
    });

    it("should not allow updating to a duplicate username or email", async () => {
        const id = staticData.ids.userIds[3]; // role 1, active user
        const existingUsername = "test4"
        const existingEmail = "test4@test.com";

        const { success: usernameSuccess, result: usernameResult } = await runServerActionTest(
            updateUser({
                id,
                username: existingUsername,
                email: "someemail@example.com",
                name: "Updated Name",
                role: AuthRole.inspector,
                active: false,
            })
        );
        expect(usernameSuccess).toBe(false);
        expect(usernameResult).toEqual(expect.objectContaining({
            error: expect.objectContaining({
                formElement: "username"
            })
        }));

        const { success: emailSuccess , result: emailResult } = await runServerActionTest(
            updateUser({
                id,
                username: "uniqueusername",
                email: existingEmail,
                name: "Updated Name",
                role: AuthRole.inspector,
                active: false,
            })
        );
        expect(emailSuccess).toBe(false);
        expect(emailResult).toEqual(expect.objectContaining({
            error: expect.objectContaining({
                formElement: "email"
            })
        }));
    });

    it("should store the email lowercased and reject a duplicate that differs only in case", async () => {
        const id = staticData.ids.userIds[3];
        const input = { id, username: "test1", name: "Test Nutzer", role: AuthRole.user, active: true };

        // own email in another spelling is no conflict
        const own = await runServerActionTest(updateUser({ ...input, email: "TEST1@Test.com" }));
        expect(own.success).toBe(true);
        expect((await prisma.user.findUnique({ where: { id } }))?.email).toBe("test1@test.com");

        const duplicate = await runServerActionTest(updateUser({ ...input, email: "Test4@TEST.com" }));
        expect(duplicate.success).toBe(false);
        expect(duplicate.result).toEqual({ error: { message: "user.email.duplication", formElement: "email" } });
    });

    it("should return the form error when parallel updates use the same email", async () => {
        const update = (index: number, username: string) => runServerActionTest(updateUser({
            id: staticData.ids.userIds[index], username, email: "same@example.com", name: "Same", role: AuthRole.user, active: true,
        }));
        const results = await Promise.all([update(3, "test1"), update(4, "test5")]);

        expect(results.filter(r => r.success)).toHaveLength(1);
        expect(results.find(r => !r.success)?.result).toEqual({
            error: { message: "user.email.duplication", formElement: "email" },
        });
    });

    describe("self-role-change guard", () => {
        beforeEach(() => {
            global.__USERID__ = staticData.ids.userIds[0];
        });
        afterEach(() => {
            delete global.__USERID__;
        });

        it("should return selfChange error when session user tries to change their own role", async () => {
            const id = staticData.ids.userIds[0];

            const { success, result } = await runServerActionTest(
                updateUser({
                    id,
                    username: "selfupd01",
                    email: "selfupd01@example.com",
                    name: "Test Admin",
                    role: AuthRole.user,
                    active: true,
                })
            );

            expect(success).toBe(false);
            expect(result).toEqual(expect.objectContaining({
                error: expect.objectContaining({
                    formElement: "role",
                    message: "user.role.selfChange",
                }),
            }));

            const userAfter = await prisma.user.findUnique({ where: { id } });
            expect(userAfter?.role).toBe(AuthRole.admin);
        });

        it("should allow updating own record when role is unchanged", async () => {
            const id = staticData.ids.userIds[0];
            const currentUser = await prisma.user.findUnique({ where: { id } });

            const { success } = await runServerActionTest(
                updateUser({
                    id,
                    username: "selfupd01",
                    email: "selfupd01@example.com",
                    name: "Updated Own Name",
                    role: currentUser!.role,
                    active: true,
                })
            );

            expect(success).toBe(true);
        });
    });
});


