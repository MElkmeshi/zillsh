import { expect, test, type Page } from "@playwright/test";
import { instanceTab, newMember, odoo, sharedInstance } from "./helpers";
import { teamUrl } from "./test-user";

// Runs in the "backups" project, after "production": e2e/production.spec.ts has made
// "shop", which e2e/instances.spec.ts created, the production instance this spec backs
// up and restores, and no other playbook runs on the test server meanwhile. Then shop's
// History (T-122) lists that backup and that restore beside its updates and opens their
// logs; with ZILL_E2E_SCREENSHOTS set, it photographs History and the backup's log.

const instanceHost = "shop.zill.test";
const screenshots = process.env.ZILL_E2E_SCREENSHOTS;
const s3 = {
  endpoint: process.env.ZILL_DEV_S3_ENDPOINT!, // http://s3:7070: the e2e service reaches it
  region: process.env.ZILL_DEV_S3_REGION!,
  bucket: process.env.ZILL_DEV_S3_BUCKET!,
  accessKey: process.env.ZILL_DEV_S3_ACCESS_KEY!,
  secretKey: process.env.ZILL_DEV_S3_SECRET_KEY!,
};

test.describe.configure({ mode: "serial" });

let instancePath = "";

/** Opens shop's page on its Backups tab, a link in the record's tabs. */
async function openBackups(page: Page) {
  await page.goto(instancePath);
  const backups = page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "Backups" });
  await backups.click();
  await expect(backups).toHaveAttribute("aria-current", "page");
}

const manualBackup = (page: Page) => page.getByRole("row").filter({ hasText: "Manual" }).first();

/** Picks `item` in the row's "⋯" menu. */
async function rowAction(page: Page, item: string) {
  await manualBackup(page).getByRole("button", { name: /^Actions for / }).click();
  await page.getByRole("menuitem", { name: item }).click();
}

test("an owner backs up production, changes it, restores it and sees the earlier data; download fetches both files", async ({
  page,
}) => {
  test.setTimeout(25 * 60_000);
  const partner = `Made after the backup ${Date.now()}`;

  await test.step("add T-029's storage, the team's first, so its default", async () => {
    await page.goto("/");
    await expect(page).toHaveURL(teamUrl);
    await page.getByRole("link", { name: "Settings" }).click();
    await page.getByRole("link", { name: "Backup storages" }).click();
    await page.getByRole("button", { name: "Add storage" }).click();
    const dialog = page.getByRole("dialog", { name: "Add storage" });
    await expect(dialog.getByRole("radio", { name: /^S3-compatible/ })).toBeChecked();
    for (const [label, value] of [
      ["Name", "Backups"],
      ["Endpoint", s3.endpoint],
      ["Region", s3.region],
      ["Bucket", s3.bucket],
      ["Access key", s3.accessKey],
    ]) {
      await dialog.getByRole("textbox", { name: label }).fill(value);
    }
    await dialog.getByLabel("Secret key", { exact: true }).fill(s3.secretKey);
    await dialog.getByRole("button", { name: "Add storage" }).click();
    await expect(page.getByText(/Backups added: Zillsh wrote a test object to it/)).toBeVisible();
    const row = page.getByRole("row").filter({ hasText: `${s3.bucket} at` });
    await expect(row).toContainText("BackupsDefault");
    await expect(row).toContainText("Ready");
  });

  await test.step("open the production instance's backups, from the Instances list", async () => {
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Instances" }).click();
    await page.getByRole("row").getByRole("link", { name: "shop Production", exact: true }).click();
    await expect(page.locator("[data-page-header]").filter({ visible: true })).toContainText("Production");
    instancePath = new URL(page.url()).pathname;
    await openBackups(page);
  });
  const instance = () => odoo(instanceHost, instancePath.split("/").pop()!, sharedInstance("shop").adminPassword);

  await test.step("back up now", async () => {
    expect(instance().count("res.partner", [["name", "=", partner]])).toBe(0);
    // The record's actions are in its page header; "Back up now" is in the "⋯".
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Back up now" }).click();
    // Runs on a server go one at a time: the backup waits for any still running.
    await expect(manualBackup(page)).toContainText("Succeeded", { timeout: 10 * 60_000 });
  });

  await test.step("change the data, restore the backup, and see the earlier data again", async () => {
    expect(instance().create("res.partner", { name: partner })).toBeGreaterThan(0);
    expect(instance().count("res.partner", [["name", "=", partner]])).toBe(1);

    await rowAction(page, "Restore…");
    const dialog = page.getByRole("alertdialog");
    await dialog.getByRole("textbox", { name: /to confirm/ }).fill(instanceHost);
    await dialog.getByRole("button", { name: "Restore" }).click();

    // While it restores, the instance answers nothing, or not yet with the old data.
    const count = () => {
      try {
        return instance().count("res.partner", [["name", "=", partner]]);
      } catch {
        return -1;
      }
    };
    await expect.poll(count, { timeout: 3 * 60_000, intervals: [2_000] }).toBe(0);
    await expect(page.getByText("Running", { exact: true }).filter({ visible: true }).first()).toBeVisible({
      timeout: 60_000,
    });
  });

  await test.step("download offers two links that fetch the files", async () => {
    await openBackups(page);
    await rowAction(page, "Download");
    const links = page.getByRole("alertdialog", { name: /^Download the backup of / });
    await expect(links).toContainText("15 minutes");
    const database = await links.getByRole("link", { name: "Database" }).getAttribute("href");
    const files = await links.getByRole("link", { name: "Files" }).getAttribute("href");

    // Pre-signed for http://s3:7070, which only the services reach: fetched from here.
    const dump = Buffer.from(await (await fetch(database!)).arrayBuffer());
    expect(dump.subarray(0, 5).toString()).toBe("PGDMP"); // pg_dump's custom format
    const tarball = Buffer.from(await (await fetch(files!)).arrayBuffer());
    expect([tarball[0], tarball[1]]).toEqual([0x1f, 0x8b]); // gzip
  });
});

test("a developer sees the backups and their logs, but no buttons to make, download or restore them", async ({
  page,
  browser,
}) => {
  await page.goto(instancePath);
  const other = await newMember(
    page,
    browser,
    instancePath.split("/")[2],
    { name: "Bea Backup", email: "bea@example.com" },
    "developer",
  );
  const devPage = await other.newPage();
  await openBackups(devPage);

  await expect(manualBackup(devPage)).toContainText("Succeeded");
  await expect(devPage.getByRole("button", { name: /Back up|Download|Restore|^Actions for / })).toHaveCount(0);
  // Nor in the page header: a developer has no "⋯" at all.
  await expect(devPage.getByRole("button", { name: "More actions" })).toHaveCount(0);

  // A backup's log is everyone's (T-116): its row opens it.
  await manualBackup(devPage).getByRole("button", { name: /^Log of the backup of / }).click();
  const log = devPage.getByRole("dialog", { name: /^Log of the backup of / });
  await expect(log.locator("[data-status]")).toHaveText("Succeeded");
  await expect(log.locator("pre")).toContainText("PLAY RECAP");
  await log.getByRole("button", { name: "Close" }).click();
  await expect(log).toBeHidden();
  await other.close();
});

test("History lists the backup and the restore beside shop's updates, newest first, and opens their logs", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(instancePath);
  await instanceTab(page, "History").click();
  await expect(page).toHaveURL(`${instancePath}/history`);
  await expect(instanceTab(page, "History")).toHaveAttribute("aria-current", "page");

  // Visible only: Next.js keeps the pages left, hidden, with their lists.
  const rows = page.locator('[data-list="primary"] tbody tr').filter({ visible: true });
  // Each kind a glyph and a word: Restore, Backup and Update.
  const restore = rows.filter({ has: page.locator('[data-kind="restore"]') }).first();
  const backup = rows.filter({ has: page.locator('[data-kind="backup"]') }).filter({ hasText: "Manual backup to Backups" }).first();
  const production = rows.filter({ has: page.locator('[data-kind="update"]') }).filter({ hasText: "Production" }).first();
  await expect(restore).toContainText(/RestoreFrom the backup of .+ UTC, in BackupsSucceeded/);
  await expect(backup).toContainText(/BackupManual backup to BackupsSucceeded/);
  await expect(production).toContainText(/UpdateProduction.*Succeeded/);
  // Newest first: the restore, the backup it restored, the update that made shop production.
  const texts = await rows.allTextContents();
  const at = (text: string) => texts.findIndex((row) => row.includes(text));
  expect(at("From the backup of")).toBeLessThan(at("Manual backup to Backups"));
  expect(at("Manual backup to Backups")).toBeLessThan(at("UpdateProduction"));

  if (screenshots) await shoot(page, "history-1440");

  await test.step("the restore's row opens its run's log, and Escape gives focus back to it", async () => {
    const open = restore.getByRole("button", { name: /^Log of the restore of / });
    await restore.getByText(/^From the backup of/).click();
    const log = page.getByRole("dialog", { name: /^Log of the restore of / });
    await expect(log.locator("[data-status]")).toHaveText("Succeeded");
    await expect(log).toContainText(/Restore of the backup of .+ UTC, in Backups, run on build-server\./);
    await expect(log.locator("pre")).toContainText("PLAY RECAP");
    await page.keyboard.press("Escape");
    await expect(log).toBeHidden();
    await expect(open).toBeFocused();
  });

  await test.step("the backup's opens from the keyboard, with Enter", async () => {
    const open = backup.getByRole("button", { name: /^Log of the backup of / });
    await open.focus();
    await page.keyboard.press("Enter");
    const log = page.getByRole("dialog", { name: /^Log of the backup of / });
    await expect(log.locator("[data-status]")).toHaveText("Succeeded");
    await expect(log).toContainText("Manual backup to Backups, run on build-server.");
    await expect(log.locator("pre")).toContainText("PLAY RECAP");
    if (screenshots) await shoot(page, "history-backup-log-1440");
    await page.keyboard.press("Escape");
    await expect(log).toBeHidden();
    await expect(open).toBeFocused();
  });

  await test.step("an update's row opens its page, under History, whose link goes back", async () => {
    await production.getByText("Production", { exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${instancePath}/updates/[0-9a-z-]+$`));
    await expect(instanceTab(page, "History")).toHaveAttribute("aria-current", "page");
    await page.getByRole("link", { name: "Back to History" }).click();
    await expect(page).toHaveURL(`${instancePath}/history`);
  });

  await test.step("the Kind filter keeps the restores", async () => {
    await page.getByRole("combobox", { name: "Kind" }).selectOption("restore");
    await expect(page).toHaveURL(`${instancePath}/history?kind=restore`);
    await expect(rows).toHaveCount(1);
    await expect(rows.first().locator('[data-kind="restore"]')).toBeVisible();
  });
});

/** Photographs the page in light and dark, into test-results/<ZILL_E2E_SCREENSHOTS>/<name>-<scheme>.png. */
async function shoot(page: Page, name: string) {
  await page.mouse.move(1439, 899); // no hover on what the shot shows
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${scheme}\\b`));
    await page.waitForTimeout(250); // colors change with a 150ms transition
    await page.screenshot({ path: `test-results/${screenshots}/${name}-${scheme}.png`, animations: "disabled" });
  }
  await page.emulateMedia({ colorScheme: "light" });
}
