import { AuthRole } from "@/lib/AuthRoles";
import { getRedirectsByAssosiation } from ".";
import { cleanData } from "../_helper/testHelper";
import { staticData } from "../../../vitest/setup-dal-integration";


describe('getRedirects', () => {

    beforeAll(() => {
        global.__ROLE__ = AuthRole.admin;
    });
    afterAll(() => {
        delete global.__ROLE__;
    });

    it('should return redirects successfully', async () => {
        const redirects = await getRedirectsByAssosiation();

        expect(redirects).toBeDefined();
        expect(redirects).toHaveLength(4);

        // assosiationId and the code suffix depend on the worker's assosiation index
        redirects.forEach(redirect => expect(redirect.assosiationId).toBe(staticData.fk_assosiation));
        const workerIndependent = cleanData(redirects, ["id", "assosiationId"]).map(
            (redirect: { code: string }) => ({ ...redirect, code: redirect.code.replace(new RegExp(`${staticData.index}$`), '') })
        );
        expect(workerIndependent).toMatchSnapshot();
    });
});