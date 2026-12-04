import { prisma } from "@/lib/db";
import { Cadet } from "@/prisma/client";
import { expect, } from "playwright/test";
import { CadetDataComponent } from "../../_playwrightConfig/pages/cadet/cadetData.component";
import { CadetDetailPage } from "../../_playwrightConfig/pages/cadet/cadetDetail.page";
import { MessagePopupComponent } from "../../_playwrightConfig/pages/popups/MessagePopup.component";
import { adminTest, inspectorTest, managerTest, userTest } from "../../_playwrightConfig/setup";


type Fixture = {
    cadet: Cadet;
    dataComponent: CadetDataComponent;
    messagePopup: MessagePopupComponent;
    cadetDetailPage: CadetDetailPage;
}
const test = adminTest.extend<Fixture>({
    cadet: async ({ staticData }, use) => use(await prisma.cadet.findUniqueOrThrow({ where: { id: staticData.ids.cadetIds[1] } })),
    dataComponent: async ({ page }, use) => use(new CadetDataComponent(page)),
    cadetDetailPage: async ({ page }, use) => use(new CadetDetailPage(page)),
    messagePopup: async ({ page }, use) => use(new MessagePopupComponent(page)),
});

userTest('Authrole: user', async ({ page, staticData: { ids } }) => {
    const dataComponent = new CadetDataComponent(page);
    const detailPage = new CadetDetailPage(page);
    await page.goto(`/de/app/cadet/${ids.cadetIds[1]}`);

    await test.step('validate', async () => {
        await Promise.all([
            expect.soft(dataComponent.div_card).toBeVisible(),
            expect.soft(dataComponent.div_header).toBeVisible(),
            expect.soft(dataComponent.txt_firstname).toBeVisible(),
            expect.soft(dataComponent.txt_lastname).toBeVisible(),
            expect.soft(dataComponent.div_active).toBeVisible(),
            expect.soft(dataComponent.txt_comment).toBeHidden(),
            expect.soft(dataComponent.div_lastInspection).toBeHidden(),
            expect.soft(dataComponent.btn_edit).toBeHidden(),
            expect.soft(detailPage.btn_menu).toBeHidden(),
        ]);
    });
});

inspectorTest('Authrole: inspector', async ({ page, staticData: { ids } }) => {
    const dataComponent = new CadetDataComponent(page);
    const detailPage = new CadetDetailPage(page);
    await page.goto(`/de/app/cadet/${ids.cadetIds[1]}`);

    await test.step('validate', async () => {
        await Promise.all([
            expect.soft(dataComponent.div_card).toBeVisible(),
            expect.soft(dataComponent.div_header).toBeVisible(),
            expect.soft(dataComponent.txt_firstname).toBeVisible(),
            expect.soft(dataComponent.txt_lastname).toBeVisible(),
            expect.soft(dataComponent.div_active).toBeVisible(),
            expect.soft(dataComponent.txt_comment).toBeVisible(),
            expect.soft(dataComponent.div_lastInspection).toBeVisible(),
            expect.soft(dataComponent.btn_edit).toBeVisible(),
            expect.soft(detailPage.btn_menu).toBeVisible(),
        ]);
    });
});
managerTest('Authrole: materialManager', async ({ page, staticData: { ids } }) => {
    const dataComponent = new CadetDataComponent(page);
    const detailPage = new CadetDetailPage(page);
    await page.goto(`/de/app/cadet/${ids.cadetIds[1]}`);

    await test.step('validate', async () => {
        await Promise.all([
            expect.soft(dataComponent.div_card).toBeVisible(),
            expect.soft(dataComponent.div_header).toBeVisible(),
            expect.soft(dataComponent.txt_firstname).toBeVisible(),
            expect.soft(dataComponent.txt_lastname).toBeVisible(),
            expect.soft(dataComponent.div_active).toBeVisible(),
            expect.soft(dataComponent.txt_comment).toBeVisible(),
            expect.soft(dataComponent.div_lastInspection).toBeVisible(),
            expect.soft(dataComponent.btn_edit).toBeVisible(),
            expect.soft(detailPage.btn_menu).toBeVisible(),
        ]);
    });
});

test.describe(() => {
    test.beforeEach(async ({ page, staticData }) => {
        await page.goto(`/de/app/cadet/${staticData.ids.cadetIds[1]}`);
    });

    test.afterEach(async ({ staticData: { cleanup } }) => {
        await cleanup.cadet();
    });

    test('validate data', async ({ dataComponent, cadet }) => {
        await test.step('validate correct data', async () => {
            await Promise.all([
                expect.soft(dataComponent.txt_firstname).toHaveValue(cadet.firstname),
                expect.soft(dataComponent.txt_lastname).toHaveValue(cadet.lastname),
                expect.soft(dataComponent.txt_comment).toHaveValue(cadet.comment),
                expect.soft(dataComponent.div_lastInspection).toHaveText('13.08.2023'),
                expect.soft(dataComponent.div_active).toHaveText('Aktiv'),
            ]);
        });

        await test.step('validate elements not editable', async () => {
            await Promise.all([
                expect.soft(dataComponent.txt_firstname).toBeDisabled(),
                expect.soft(dataComponent.txt_lastname).toBeDisabled(),
                expect.soft(dataComponent.txt_comment).toBeDisabled(),
            ]);
        });
    });

    test('edit', async ({ dataComponent, cadet }) => {
        const testData = {
            firstname: 'firstname',
            lastname: 'lastname',
            comment: 'comment for testing',
        }

        await test.step('check editable', async () => {
            await dataComponent.btn_edit.click();
            await expect(dataComponent.btn_save).toBeVisible();

            await Promise.all([
                expect.soft(dataComponent.txt_firstname).toBeEnabled(),
                expect.soft(dataComponent.txt_lastname).toBeEnabled(),
                expect.soft(dataComponent.txt_comment).toBeEnabled(),
                expect.soft(dataComponent.btn_edit).toBeHidden(),
                expect.soft(dataComponent.btn_save).toBeVisible(),
                expect.soft(dataComponent.btn_cancel).toBeVisible(),
            ]);
        });

        await test.step('change data & cancel', async () => {
            await dataComponent.txt_firstname.fill(testData.firstname);
            await dataComponent.txt_lastname.fill(testData.lastname);
            await dataComponent.txt_comment.fill(testData.comment);

            await dataComponent.btn_cancel.click();
        });

        await test.step('validate', async () => {
            await Promise.all([
                expect.soft(dataComponent.txt_firstname).toHaveValue(cadet.firstname),
                expect.soft(dataComponent.txt_lastname).toHaveValue(cadet.lastname),
                expect.soft(dataComponent.txt_comment).toHaveValue(cadet.comment),
                expect.soft(dataComponent.div_active).toHaveText('Aktiv'),
            ]);
        });

        await test.step('change data & save', async () => {
            await dataComponent.btn_edit.click();
            await expect(dataComponent.btn_save).toBeVisible();
            await dataComponent.txt_firstname.fill(testData.firstname);
            await dataComponent.txt_lastname.fill(testData.lastname);
            await dataComponent.txt_comment.fill(testData.comment);

            await dataComponent.btn_save.click();
            await dataComponent.btn_edit.isEnabled();
        });

        await test.step('validate ui', async () => {
            await Promise.all([
                expect.soft(dataComponent.txt_firstname).toHaveValue(testData.firstname),
                expect.soft(dataComponent.txt_lastname).toHaveValue(testData.lastname),
                expect.soft(dataComponent.txt_comment).toHaveValue(testData.comment),
                expect.soft(dataComponent.div_active).toHaveText('Aktiv'),
            ]);
        });

        await test.step('validate db', async () => {
            const dbCadet = await prisma.cadet.findUniqueOrThrow({
                where: { id: cadet.id }
            });  
            
            expect(dbCadet).toMatchObject({
                ...testData,
                status: 'ACTIVE',
                deletedAt: null,
            });
        });
    });
});
