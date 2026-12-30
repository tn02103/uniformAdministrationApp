import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { staticData, wrongOrganisation } from "../../../vitest/setup-dal-integration";
import { runServerActionTest } from "../_helper/testHelper";
import { createUser } from "./create";
import { compareSync } from "bcrypt";

describe("<User> createUser", () => {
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

    const validInput = {
        username: "newusr",
        email: "newuser@example.com",
        name: "New User",
        role: AuthRole.user,
        active: true,
    };

    it("should create a user in the database with explicit email", async () => {
        const { success } = await runServerActionTest(createUser(validInput));
        expect(success).toBe(true);

        const created = await prisma.user.findFirst({
            where: {
                organisationId: staticData.ids.organisationId,
                username: validInput.username,
            },
        });
        expect(created).not.toBeNull();
        expect(created?.email).toBe(validInput.email);
        expect(created?.name).toBe(validInput.name);
        expect(created?.active).toBe(validInput.active);
        expect(created?.role).toBe(validInput.role);
    });

    it("should return error on duplicate username and email", async () => {
        // First creation should succeed
        await runServerActionTest(createUser(validInput));

        // Second creation with same username should fail
        const { success: successUsername, result: resultUsername } = await runServerActionTest(
            createUser({ ...validInput, email: "uniqueemail@example.com" })
        );
        expect(successUsername).toBe(false);
        expect(resultUsername).toEqual(expect.objectContaining({
            error: expect.objectContaining({
                formElement: "username",
            }),
        }));

        // Second creation with same email should fail
        const { success: successEmail, result: resultEmail } = await runServerActionTest(
            createUser({ ...validInput, username: "uniqueusername" })
        );
        expect(successEmail).toBe(false);
        expect(resultEmail).toEqual(expect.objectContaining({
            error: expect.objectContaining({
                formElement: "email",
            }),
        }));
    });

    it("should store username and email trimmed and lowercased", async () => {
        const { success } = await runServerActionTest(
            createUser({ ...validInput, username: " NewUsr ", email: " NewUser@Example.COM " })
        );
        expect(success).toBe(true);

        const created = await prisma.user.findFirst({
            where: { organisationId: staticData.ids.organisationId, username: "newusr" },
        });
        expect(created?.email).toBe("newuser@example.com");
    });

    it("should reject an email that differs from an existing one only in case", async () => {
        const { success, result } = await runServerActionTest(createUser({ ...validInput, email: "TEST4@Test.com" }));
        expect(success).toBe(false);
        expect(result).toEqual({ error: { message: "user.email.duplication", formElement: "email" } });
    });

    it("should allow an email that is used in another organisation", async () => {
        const otherUser = await prisma.user.findUniqueOrThrow({ where: { id: wrongOrganisation.ids.userIds[4] } });
        // the test organisations have the same users: free the email in the own one
        await prisma.user.delete({ where: { id: staticData.ids.userIds[4] } });

        const { success } = await runServerActionTest(createUser({ ...validInput, email: otherUser.email }));
        expect(success).toBe(true);
    });

    it.each([
        { field: "email", second: { username: "newusr2" } },
        { field: "username", second: { email: "newuser2@example.com" } },
    ])("should return the form error when parallel requests use the same $field", async ({ field, second }) => {
        const results = await Promise.all([
            runServerActionTest(createUser(validInput)),
            runServerActionTest(createUser({ ...validInput, ...second })),
        ]);

        expect(results.filter(r => r.success)).toHaveLength(1);
        expect(results.find(r => !r.success)?.result).toEqual({
            error: { message: `user.${field}.duplication`, formElement: field },
        });
    });

    it("should hash the password and set changePasswordOnLogin to true", async () => {
        const { success, result } = await runServerActionTest(createUser(validInput));
        expect(success).toBe(true);

        const created = await prisma.user.findFirst({
            where: {
                organisationId: staticData.ids.organisationId,
                username: validInput.username,
            },
            omit: { password: false },
        });
        expect(created).not.toBeNull();
        expect(compareSync(result.tempPassword, created!.password)).toBe(true);
        expect(created?.changePasswordOnLogin).toBe(true);
    });
});
