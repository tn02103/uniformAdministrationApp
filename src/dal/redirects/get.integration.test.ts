import { AuthRole } from "@/lib/AuthRoles";
import { getRedirectsByOrganisation } from ".";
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
        const redirects = await getRedirectsByOrganisation();

        expect(redirects).toBeDefined();
        expect(redirects).toHaveLength(4);

        // organisationId and the code suffix depend on the worker's organisation index
        redirects.forEach(redirect => expect(redirect.organisationId).toBe(staticData.organisationId));
        const workerIndependent = cleanData(redirects, ["id", "organisationId"]).map(
            (redirect: { code: string }) => ({ ...redirect, code: redirect.code.replace(new RegExp(`${staticData.index}$`), '') })
        );
        expect(workerIndependent).toMatchSnapshot();
    });
});