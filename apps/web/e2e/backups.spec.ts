import { expect, test, type Page } from "@playwright/test";
import { backUpNow, instanceStatus, instanceTab, newMember, odoo, sharedInstance } from "./helpers";
import { teamUrl } from "./test-user";

// Runs in the "backups" project, after "production": e2e/production.spec.ts has made
// "shop", which e2e/instances.spec.ts created, the production instance this spec backs
// up and restores, and no other playbook runs on the test server meanwhile. Then shop's
// History (T-122) lists that backup and that restore beside its updates and opens their
// logs; with ZILL_E2E_SCREENSHOTS set, it photographs History and the backup's log. Then
// (decision 0015, T-125) it backs shop's database up alone, and starts a new instance
// from shop's full backup, follows it to Running and removes it, so the projects after
// this one find the instances they did before. With ZILL_E2E_SCREENSHOTS set, it also
// photographs Back up now's choice, the Download dialog and New instance from a backup.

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

/** shop's newest manual backup with its filestore: the one this spec restores, downloads and starts an instance from. */
const manualBackup = (page: Page) =>
  page.getByRole("row").filter({ hasText: "Manual" }).filter({ hasText: "With filestore" }).first();

/** Picks `item` in the row's "⋯" menu. */
async function rowAction(page: Page, item: string) {
  await manualBackup(page).getByRole("button", { name: /^Actions for / }).click();
  await page.getByRole("menuitem", { name: item }).click();
}

test("an owner backs up production, changes it, restores it and sees the earlier data; Download gives its .dump and Odoo's zip, prepared first", async ({
  page,
}) => {
  test.setTimeout(35 * 60_000);
  await page.setViewportSize({ width: 1440, height: 900 }); // for the screenshots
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
    // The record's actions are in its page header; "Back up now…" is in the "⋯", and asks
    // with filestore, the default, or the database only.
    await backUpNow(page, "With filestore", screenshots ? () => shoot(page, "back-up-now-1440") : undefined);
    await expect(page.getByText("A backup of shop is queued.").filter({ visible: true })).toBeVisible();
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

  const links = page.getByRole("dialog", { name: /^Download the backup of / });
  await test.step("Download gives the database alone, in pg_dump's custom format", async () => {
    await openBackups(page);
    await rowAction(page, "Download");
    await expect(links).toContainText("15 minutes");
    const database = await links.getByRole("link", { name: "Download database only (.dump)" }).getAttribute("href");
    // Pre-signed for http://s3:7070, which only the services reach: fetched from here.
    const dump = Buffer.from(await (await fetch(database!)).arrayBuffer());
    expect(dump.subarray(0, 5).toString()).toBe("PGDMP"); // pg_dump's custom format
  });

  await test.step("Odoo's zip is prepared first: its run's log follows it, and its link shows once it is ready", async () => {
    const zip = links.locator('[data-format="Odoo backup (.zip)"]');
    await expect(zip).toContainText("Restore it there or on odoo.sh.");
    await expect(links.getByRole("link", { name: "Download Odoo backup (.zip)" })).toHaveCount(0);
    await links.getByRole("button", { name: "Prepare" }).click();
    await expect(zip.locator("[data-status]")).toHaveText("Preparing");
    await zip.getByRole("button", { name: "View log" }).click();
    const log = page.getByRole("dialog", { name: /^Log of Odoo's zip of the backup of / });
    // Followed to its end: runs on a server go one at a time.
    await expect(log.locator("[data-status]")).toHaveText("Ready", { timeout: 10 * 60_000 });
    await expect(log.locator("pre")).toContainText("PLAY RECAP");
    await log.getByRole("button", { name: "Close" }).click();
    await expect(log).toBeHidden();
    await expect(zip.getByRole("button", { name: "View log" })).toBeFocused();

    // The API says the backup changed when the run ended: the link shows without opening again.
    const link = links.getByRole("link", { name: "Download Odoo backup (.zip)" });
    await expect(link).toBeVisible();
    await expect(zip).toContainText(/Ready, [\d.]+ [KM]B\./);
    if (screenshots) await shoot(page, "download-1440");
    const archive = Buffer.from(await (await fetch((await link.getAttribute("href"))!)).arrayBuffer());
    expect(archive.subarray(0, 2).toString()).toBe("PK"); // a zip
    // Odoo's own: its names are in the archive's directory, in plain text.
    for (const name of ["dump.sql", "manifest.json", "filestore/"]) expect(archive.includes(name), name).toBe(true);
    await links.getByRole("button", { name: "Close" }).click();
    await expect(links).toBeHidden();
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


test("Back up now… of the database only: marked on Backups and History, no Files size, Restore keeps the filestore, Download gives its .dump alone", async ({
  page,
}) => {
  test.setTimeout(15 * 60_000);
  await page.goto(instancePath);
  await backUpNow(page, "Database only");
  await expect(page.getByText("A database-only backup of shop is queued.").filter({ visible: true })).toBeVisible();
  await instanceTab(page, "Backups").click();
  await expect(instanceTab(page, "Backups")).toHaveAttribute("aria-current", "page");
  const row = page.getByRole("row").filter({ hasText: "Database only" }).first();
  await expect(row).toContainText("Manual");
  // Runs on a server go one at a time: the backup waits for any still running.
  await expect(row).toContainText("Succeeded", { timeout: 10 * 60_000 });
  // Time, Kind, Contents, Storage, Database, Files, Status: its Files empty, not 0.
  await expect(row.locator("td").nth(2)).toHaveText("Database only");
  await expect(row.locator("td").nth(5)).toHaveText("–");

  await test.step("Restore… says the instance keeps its own filestore", async () => {
    await row.getByRole("button", { name: /^Actions for / }).click();
    await page.getByRole("menuitem", { name: "Restore…" }).click();
    const dialog = page.getByRole("alertdialog", { name: /^Restore the backup of / });
    await expect(dialog).toContainText("which is database only: the instance keeps its own filestore");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
  });

  await test.step("Download gives its .dump, and no zip", async () => {
    await row.getByRole("button", { name: /^Actions for / }).click();
    await page.getByRole("menuitem", { name: "Download" }).click();
    const links = page.getByRole("dialog", { name: /^Download the backup of / });
    const database = links.getByRole("link", { name: "Download database only (.dump)" });
    await expect(database).toBeVisible();
    await expect(links).toContainText("this backup holds no filestore");
    await expect(links.getByRole("link")).toHaveCount(1);
    await expect(links.getByRole("button", { name: /Prepare/ })).toHaveCount(0);
    const dump = Buffer.from(await (await fetch((await database.getAttribute("href"))!)).arrayBuffer());
    expect(dump.subarray(0, 5).toString()).toBe("PGDMP");
    await links.getByRole("button", { name: "Close" }).click();
  });

  await test.step("History says so after its storage", async () => {
    await instanceTab(page, "History").click();
    const backup = page
      .locator('[data-list="primary"] tbody tr')
      .filter({ visible: true })
      .filter({ has: page.locator('[data-kind="backup"]') })
      .first();
    await expect(backup).toContainText(/BackupManual backup to BackupsDatabase onlySucceeded/);
  });
});

test("New instance from this backup…: shop's full backup becomes a new instance, with its code, neutralized, that reaches Running; then it is removed", async ({
  page,
}) => {
  // A new instance takes 4 to 6 minutes once the server has Odoo 17.0; its removal one or two.
  test.setTimeout(30 * 60_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const shop = sharedInstance("shop");
  const name = "shop-restored";
  instancePath ||= shop.path; // the first test sets it; run alone, this test finds it here
  const { serverName } = (await (await page.request.get(`/api${instancePath}`)).json()) as { serverName: string };

  await test.step("the backup's ⋯ opens New instance with it chosen, saying what it brings", async () => {
    await openBackups(page);
    await rowAction(page, "New instance from this backup…");
    await expect(page.getByRole("heading", { level: 1, name: "New instance" })).toBeVisible();
    await expect(page.getByRole("radio", { name: /^A backup/ })).toBeChecked();
    const picker = page.getByRole("combobox", { name: "Backup" });
    await expect(picker.locator("option:checked")).toContainText("Odoo 17.0");
    await expect(picker.locator("option:checked")).not.toContainText("database only");
    const brings = page.getByRole("list", { name: "What it brings" });
    await expect(brings).toContainText("Odoo 17.0, which the new instance runs.");
    await expect(brings).toContainText("Its database and filestore.");
    // The version is shown, not chosen; the database is the backup's, so nothing of Odoo's to create.
    await expect(page.getByRole("textbox", { name: "Odoo version" })).toHaveValue("17.0");
    await expect(page.getByRole("checkbox", { name: "Demo data" })).toHaveCount(0);
    // shop's repositories, at the backup's commits, none missing.
    const repositories = page.getByRole("list", { name: "Repositories" });
    await expect(repositories.getByRole("listitem").first()).toContainText(/ at [0-9a-f]{7}/);
    await expect(repositories).not.toContainText("Missing");
    await expect(page.getByText(/^From a backup, off: Odoo neutralizes the copy/)).toBeVisible();

    await page.getByRole("textbox", { name: "Name", exact: true }).fill(name);
    await expect(page.getByRole("textbox", { name: "Domain", exact: true })).toHaveValue(`${name}.zill.test`);
    await page.getByRole("combobox", { name: "Server" }).selectOption({ label: serverName });
    if (screenshots) {
      // As tall as the form, so its footer, sticky at the window's bottom, covers none of it.
      await page.setViewportSize({ width: 1440, height: 1300 });
      await shoot(page, "new-instance-from-a-backup-1440");
      await page.setViewportSize({ width: 1440, height: 900 });
    }
  });

  const id = await test.step("create it: no admin password, as its users are shop's; it reaches Running", async () => {
    await page.getByRole("button", { name: "Create instance" }).click();
    const dialog = page.getByRole("alertdialog", { name: `${name} starts from the backup` });
    await expect(dialog).toContainText("Its users and passwords are the backup's");
    await expect(dialog.getByRole("textbox", { name: "Password" })).toHaveCount(0);
    await dialog.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
    await instanceStatus(page, "Running", 20);
    return new URL(page.url()).pathname.split("/").pop()!;
  });

  await test.step("its Odoo takes shop's admin password, and is neutralized", async () => {
    const copy = odoo(`${name}.zill.test`, id, shop.adminPassword);
    expect(copy.param("database.is_neutralized")).toBe("true");
    expect(copy.count("res.users", [["login", "=", "admin"]])).toBe(1);
  });

  await test.step("remove it, so the projects after this one find the instances they did", async () => {
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Remove instance…" }).click();
    const dialog = page.getByRole("alertdialog", { name: `Remove ${name}?` });
    await expect(dialog.getByRole("checkbox", { name: "Take a final backup first" })).toHaveAttribute("aria-checked", "false");
    await dialog.getByRole("button", { name: `Remove ${name}`, exact: true }).click();
    await expect(page).toHaveURL(/\/instances$/);
    const row = page.getByRole("row").filter({ has: page.getByRole("link", { name, exact: true }) });
    await expect(row).toHaveCount(0, { timeout: 10 * 60_000 });
  });
});

/** Photographs the page in light and dark, into test-results/<ZILL_E2E_SCREENSHOTS>/<name>-<scheme>.png. */
async function shoot(page: Page, name: string) {
  await page.mouse.move(1439, (page.viewportSize()?.height ?? 900) - 1); // no hover on what the shot shows
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${scheme}\\b`));
    await page.waitForTimeout(250); // colors change with a 150ms transition
    await page.screenshot({ path: `test-results/${screenshots}/${name}-${scheme}.png`, animations: "disabled" });
  }
  await page.emulateMedia({ colorScheme: "light" });
}
