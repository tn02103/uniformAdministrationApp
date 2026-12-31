import { AnonymizationMode } from "@/prisma/client";
import dayjs from "@/lib/dayjs";
import { Page } from "playwright";
import { expect } from "playwright/test";
import { SidebarPage } from "../../_playwrightConfig/pages/global/Sidebar.component";
import { ToastTestComponent } from "../../_playwrightConfig/pages/global/Toast.component";
import { inspectorTest, managerTest } from "../../_playwrightConfig/setup";
import german from "../../../public/locales/de";

const OVERVIEW_URL = "/de/app/cadet/resignation";
const t = german.resignation.managementOverview;

/** Row actions are only visible while the row is hovered */
const clickRowAction = async (page: Page, rowName: string, action: "open" | "delete") => {
    const row = page.getByRole("row", { name: new RegExp(rowName) });
    await row.hover();
    await row.getByRole("button", { name: action }).click();
};

type Fixture = {
    toast: ToastTestComponent;
};

const test = managerTest.extend<Fixture>({
    toast: async ({ page }, use) => use(new ToastTestComponent(page)),
});

test.describe("Resignation management overview", () => {

    test.afterEach(async ({ staticData }) => {
        await staticData.cleanup.cadet();
        await staticData.cleanup.resignationProcess();
        await staticData.setAnonymizationMode(staticData.data.assosiationConfiguration.anonymizationMode);
    });

    test("lists active processes and resigned members", async ({ page, staticData }) => {
        const resigning = staticData.data.cadets[10];
        const resigned = staticData.data.cadets[11];
        await page.goto(OVERVIEW_URL);

        const activeRow = page.getByRole("row", { name: new RegExp(`${resigning.firstname} ${resigning.lastname}`) });
        const resignedRow = page.getByRole("row", { name: new RegExp(`${resigned.firstname} ${resigned.lastname}`) });

        await expect(page.getByRole("heading", { name: t.headerActive })).toBeVisible();
        await expect(activeRow).toBeVisible();
        await expect(activeRow).toContainText("0 / 2");
        await expect(resignedRow).toBeVisible();
        await expect(resignedRow).toContainText("2 / 2");
    });

    test("completing a checklist item persists and finishing the process moves the member to the finished list", async ({ page, staticData }) => {
        const resigning = staticData.data.cadets[10];
        const fullname = `${resigning.firstname} ${resigning.lastname}`;
        await page.goto(OVERVIEW_URL);

        await test.step("complete a checklist item", async () => {
            await clickRowAction(page, fullname, "open");
            const offcanvas = page.getByRole("dialog");
            await expect(offcanvas).toContainText(t.offcanvas.processDetails.inProgress);

            await offcanvas.getByRole("button", { name: "Hose abgeben" }).click();
            await expect(page.getByRole("row", { name: new RegExp(fullname) })).toContainText("1 / 2");
        });

        await test.step("state is kept after reload", async () => {
            await page.reload();
            await expect(page.getByRole("row", { name: new RegExp(fullname) })).toContainText("1 / 2");
        });

        await test.step("finish the process", async () => {
            await clickRowAction(page, fullname, "open");
            await page.getByRole("dialog").getByRole("button", { name: t.offcanvas.completeProcess }).click();

            await expect(page.getByRole("dialog")).toBeHidden();
            await expect(page.getByTestId("div_noData")).toHaveText(t.noDataActive);
            const finishedRow = page.getByRole("row", { name: new RegExp(fullname) });
            await expect(finishedRow).toBeVisible();
            await expect(finishedRow).toContainText("1 / 2");
        });

        await test.step("finished process is shown read-only", async () => {
            await clickRowAction(page, fullname, "open");
            const offcanvas = page.getByRole("dialog");
            await expect(offcanvas).toContainText(t.offcanvas.processDetails.completed);
            await expect(offcanvas.getByRole("button", { name: "Jacke abgeben" })).toBeDisabled();
            await expect(offcanvas.getByRole("button", { name: t.offcanvas.completeProcess })).toBeHidden();
            await expect(offcanvas.getByRole("button", { name: t.offcanvas.cancelProcess.button })).toBeHidden();
        });
    });

    test("cancelling a running process makes the member active again", async ({ page, staticData, toast }) => {
        const resigning = staticData.data.cadets[10];
        const fullname = `${resigning.firstname} ${resigning.lastname}`;
        const modal = page.getByTestId("div_messageModal_popup");
        const cancelButton = page.getByRole("button", { name: t.offcanvas.cancelProcess.button });
        await page.goto(OVERVIEW_URL);
        await clickRowAction(page, fullname, "open");

        await test.step("declining the confirmation keeps the process", async () => {
            await cancelButton.click();
            await expect(modal).toContainText(t.offcanvas.cancelProcess.returnsKept);
            await modal.getByTestId("btn_cancel").click();
            await expect(modal).toBeHidden();
            await expect(cancelButton).toBeVisible();
        });

        await test.step("confirming removes the process", async () => {
            await cancelButton.click();
            await modal.getByTestId("btn_save").click();
            await expect(toast.toast_success).toBeVisible();
            await expect(page.getByTestId("div_noData")).toHaveText(t.noDataActive);
            await expect(page.getByRole("row", { name: new RegExp(fullname) })).toBeHidden();
        });

        await test.step("the member is active", async () => {
            await page.goto(`/de/app/cadet/${resigning.id}`);
            await expect(page.getByTestId("div_active")).toHaveText(german.common.cadet.statusValues.ACTIVE);
        });
    });

    test("shows the expected anonymization date only with anonymization mode AFTER_DAYS", async ({ page, staticData }) => {
        const resigned = staticData.data.cadets[11];
        const finishedAt = staticData.data.resignationProcesses.find((process) => process.cadetId === resigned.id)!.finishedAt!;
        const delayDays = staticData.data.assosiationConfiguration.anonymizationDelayDays;
        const header = page.getByRole("columnheader", { name: t.tableheaders.expectedAnonymization });

        await test.step("hidden with anonymization mode MANUAL", async () => {
            await page.goto(OVERVIEW_URL);
            await expect(page.getByRole("heading", { name: t.headerFinished })).toBeVisible();
            await expect(header).toBeHidden();
        });

        await test.step("exit date plus waiting period with anonymization mode AFTER_DAYS", async () => {
            await staticData.setAnonymizationMode(AnonymizationMode.AFTER_DAYS);
            await page.reload();
            await expect(header).toBeVisible();
            await expect(page.getByRole("row", { name: new RegExp(`${resigned.firstname} ${resigned.lastname}`) }))
                .toContainText(dayjs(finishedAt).add(delayDays, "day").format("DD.MM.YYYY"));
        });
    });

    test("deleting a resigned member removes the personal data and the row", async ({ page, staticData, toast }) => {
        const resigned = staticData.data.cadets[11];
        const fullname = `${resigned.firstname} ${resigned.lastname}`;
        await page.goto(OVERVIEW_URL);

        await clickRowAction(page, fullname, "delete");
        const modal = page.getByTestId("div_messageModal_popup");
        await expect(modal).toBeVisible();
        await modal.getByTestId("btn_delete").click();

        await expect(toast.toast_success).toBeVisible();
        await expect(page.getByRole("row", { name: new RegExp(fullname) })).toBeHidden();
        await expect(page.getByTestId("div_noData")).toHaveText(t.noDataFinished);
    });

    test("material manager reaches the overview through the sidebar", async ({ page }) => {
        const sidebar = new SidebarPage(page);
        await page.goto("/de/app/cadet");

        await sidebar.getNavLink(german.sidebar.links.members.resignation, german.sidebar.links.members.group).click();

        await expect(page).toHaveURL(OVERVIEW_URL);
        await expect(page.getByRole("heading", { name: t.header })).toBeVisible();
    });

    inspectorTest("inspector can not open the overview and does not see its sidebar link", async ({ page }) => {
        const sidebar = new SidebarPage(page);
        await page.goto("/de/app/cadet");
        await expect(sidebar.getNavLink(german.sidebar.links.members.create, german.sidebar.links.members.group)).toBeAttached();
        await expect(sidebar.getNavLink(german.sidebar.links.members.resignation, german.sidebar.links.members.group)).toHaveCount(0);

        await page.goto(OVERVIEW_URL);

        await expect(page.getByTestId("div_403Page")).toBeVisible();
        await expect(page.getByRole("heading", { name: t.headerActive })).toBeHidden();
    });
});
