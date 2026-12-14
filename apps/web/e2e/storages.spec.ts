import { expect, test, type Page } from "@playwright/test";
import { instanceTab, onTestServer, sharedInstance } from "./helpers";

// Runs in the "storages" project, after "backups" (T-094, decision 0011): e2e/backups.spec.ts
// has added T-029's S3 store as "Backups", the team's first storage, so its default, and
// backed shop up there. This spec adds a folder on shop's server, makes it the default and
// back, has shop back up to it, then removes an empty storage and the folder with its
// backups, while no other playbook runs on the test server. It leaves Backups alone, the
// default, which shop follows again.

test.describe.configure({ mode: "serial" });

const folderPath = "/srv/zillsh-backups";
const shop = () => sharedInstance("shop");
const teamPath = () => shop().path.split("/").slice(0, 3).join("/");
let serverName = "";
/** Where the folder's row says it is: "build-server:/srv/zillsh-backups". */
const folderPlace = () => `${serverName}:${folderPath}`;
const s3Place = `${process.env.ZILL_DEV_S3_BUCKET} at`;

/** A storage's row on Settings → Backup storages, found by where it is. */
const storageRow = (page: Page, place: string) => page.getByRole("row").filter({ hasText: place });

async function openStorages(page: Page) {
  await page.goto(`${teamPath()}/settings/backup-storage`);
  await expect(page.getByRole("heading", { name: "Backup storages" })).toBeVisible();
}

/** Picks `item` in a storage's "⋯" menu. */
async function storageAction(page: Page, name: string, item: string) {
  await page.getByRole("button", { name: `Actions for ${name}` }).click();
  await page.getByRole("menuitem", { name: item }).click();
}

/**
 * Picks shop's backup storage on its Settings tab and saves it. A choice made
 * before the page hydrates goes unseen, so the page loads again until Save shows.
 */
async function pickStorage(page: Page, label: string) {
  await page.goto(`${shop().path}/settings`);
  const select = page.getByRole("combobox", { name: "Backup storage" });
  const save = page.getByRole("button", { name: "Save", exact: true });
  let first = true;
  await expect(async () => {
    if (!first) await page.reload();
    first = false;
    await expect(page.getByRole("button", { name: "More actions" })).toBeEnabled();
    await select.selectOption({ label });
    await expect(save).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 60_000 });
  await save.click();
}

/** How many database dumps the folder holds on the test server. */
const dumpsInFolder = () => Number(onTestServer(`sudo find ${folderPath} -name database.dump | wc -l`).trim());

test("an owner adds a folder on shop's server, which Zillsh sets up, and tests its connection", async ({ page }) => {
  test.setTimeout(10 * 60_000);
  const answer = await page.request.get(`/api${teamPath()}/instances/${shop().id}`);
  serverName = ((await answer.json()) as { serverName: string }).serverName;

  await openStorages(page);
  await page.getByRole("button", { name: "Add storage" }).click();
  const dialog = page.getByRole("dialog", { name: "Add storage" });
  await dialog.getByRole("radio", { name: /^A folder on a server/ }).click();
  await dialog.getByRole("textbox", { name: "Name" }).fill("Folder");
  await dialog.getByRole("combobox", { name: "Server" }).selectOption({ label: serverName });
  await dialog.getByRole("textbox", { name: "Folder" }).fill(folderPath);
  await dialog.getByRole("button", { name: "Add storage" }).click();
  await expect(page.getByText(`Folder added: Zillsh is setting up its folder on ${serverName}.`)).toBeVisible();

  const row = storageRow(page, folderPlace());
  await expect(row).toContainText("Server folder");
  // Setting up, then Ready: the live stream refreshes the page when its run ends.
  await expect(row).toContainText("Ready", { timeout: 5 * 60_000 });
  expect(onTestServer(`getent passwd zillsh-backup >/dev/null && sudo test -d ${folderPath}/backups && echo set-up`)).toContain(
    "set-up",
  );

  await row.getByRole("button", { name: "Test connection to Folder" }).click();
  await expect(page.getByText("Folder: Zillsh wrote to it and cleaned up after itself")).toBeVisible({
    timeout: 60_000,
  });
});

test("an owner makes the folder the default, which shop follows, then Backups again", async ({ page }) => {
  await openStorages(page);
  await storageAction(page, "Folder", "Make default");
  await expect(storageRow(page, folderPlace())).toContainText("FolderDefault");
  await expect(storageRow(page, s3Place)).not.toContainText("Default");

  // shop follows the default: its picker says where that is now.
  await page.goto(`${shop().path}/settings`);
  const select = page.getByRole("combobox", { name: "Backup storage" });
  await expect(select).toHaveValue("");
  await expect(select.locator("option").first()).toHaveText("Default (Folder)");

  await openStorages(page);
  await storageAction(page, "Backups", "Make default");
  await expect(storageRow(page, s3Place)).toContainText("BackupsDefault");
  await expect(storageRow(page, folderPlace())).not.toContainText("Default");
});

test("shop picks the folder, and a backup lands there, which downloads through Zillsh", async ({ page }) => {
  test.setTimeout(15 * 60_000);
  const before = dumpsInFolder();
  await pickStorage(page, "Folder");
  await expect(page.getByText("shop's next backups go to Folder.")).toBeVisible();

  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Back up now" }).click();
  await expect(page.getByText("A backup of shop is queued.").filter({ visible: true })).toBeVisible();
  await instanceTab(page, "Backups").click();
  await expect(instanceTab(page, "Backups")).toHaveAttribute("aria-current", "page");
  const newest = page.getByRole("row").filter({ hasText: "Manual" }).first();
  await expect(newest).toContainText("Folder");
  // Runs on a server go one at a time: the backup waits for any still running.
  await expect(newest).toContainText("Succeeded", { timeout: 10 * 60_000 });
  expect(dumpsInFolder()).toBe(before + 1);

  // Streamed from the folder through the API, with the session: the dashboard's /api.
  await newest.getByRole("button", { name: /^Actions for / }).click();
  await page.getByRole("menuitem", { name: "Download" }).click();
  const links = page.getByRole("alertdialog", { name: /^Download the backup of / });
  await expect(links).toContainText("which Zillsh streams from the backup's storage");
  const database = await links.getByRole("link", { name: "Database" }).getAttribute("href");
  const files = await links.getByRole("link", { name: "Files" }).getAttribute("href");
  expect(database).toMatch(/^\/api\/teams\/[^/]+\/backups\/[^/]+\/files\/database\.dump$/);
  const dump = await page.request.get(database!);
  expect(dump.ok()).toBe(true);
  expect((await dump.body()).subarray(0, 5).toString()).toBe("PGDMP"); // pg_dump's custom format
  const tarball = await (await page.request.get(files!)).body();
  expect([tarball[0], tarball[1]]).toEqual([0x1f, 0x8b]); // gzip
  await links.getByRole("button", { name: "Close" }).click();
});

test("an owner removes an empty storage at once, and the folder with its backups, once shop picks another", async ({
  page,
}) => {
  test.setTimeout(10 * 60_000);

  await test.step("the folder holds a backup: removing it needs the box, and shop picks it", async () => {
    await openStorages(page);
    await storageAction(page, "Folder", "Remove…");
    const dialog = page.getByRole("alertdialog", { name: "Remove Folder?" });
    await expect(dialog).toContainText(`Zillsh takes its SFTP user off ${serverName}.`);
    const remove = dialog.getByRole("button", { name: "Remove storage" });
    await expect(remove).toBeDisabled();
    await dialog.getByRole("checkbox", { name: /^Delete its \d+ backups? too$/ }).click();
    await remove.click();
    await expect(dialog.getByRole("alert")).toHaveText("shop picks it: give it another storage in its Settings first.");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toHaveCount(0);
  });

  await test.step("shop goes back to the default", async () => {
    await pickStorage(page, "Default (Backups)");
    await expect(page.getByText("shop's next backups go to the default, Backups.")).toBeVisible();
  });

  await test.step("an SFTP storage with its own key: its public key right after it is added; removed at once, empty", async () => {
    await openStorages(page);
    await page.getByRole("button", { name: "Add storage" }).click();
    const dialog = page.getByRole("dialog", { name: "Add storage" });
    await dialog.getByRole("radio", { name: /^SFTP/ }).click();
    await dialog.getByRole("textbox", { name: "Name" }).fill("Box");
    await dialog.getByRole("textbox", { name: "Host" }).fill("testserver");
    await dialog.getByRole("textbox", { name: "User" }).fill("ubuntu");
    await dialog.getByRole("textbox", { name: "Path" }).fill("box-backups");
    await dialog.getByRole("button", { name: "Add storage" }).click();
    const key = page.getByRole("dialog", { name: "Add the key of Box to testserver" });
    await expect(key.getByRole("textbox", { name: "Public key" })).toHaveValue(/^ssh-ed25519 \S+/);
    await key.getByRole("button", { name: "Done" }).click();
    const row = storageRow(page, "ubuntu@testserver:box-backups");
    await expect(row).toContainText("Untested");

    await storageAction(page, "Box", "Remove…");
    const confirm = page.getByRole("alertdialog", { name: "Remove Box?" });
    await expect(confirm.getByRole("checkbox")).toHaveCount(0);
    await confirm.getByRole("button", { name: "Remove storage" }).click();
    await expect(page.getByText("Box removed.")).toBeVisible();
    await expect(row).toHaveCount(0);
  });

  await test.step("the folder, with its backups: taken down on its server, and gone from shop's backups", async () => {
    await storageAction(page, "Folder", "Remove…");
    const dialog = page.getByRole("alertdialog", { name: "Remove Folder?" });
    await dialog.getByRole("checkbox", { name: /^Delete its \d+ backups? too$/ }).click();
    await dialog.getByRole("button", { name: "Remove storage" }).click();
    await expect(page.getByText(`Folder is being removed from ${serverName}.`)).toBeVisible();
    // Removing, then gone once its run ends.
    await expect(storageRow(page, folderPlace())).toHaveCount(0, { timeout: 5 * 60_000 });
    expect(onTestServer("getent passwd zillsh-backup || echo gone").trim()).toBe("gone");
    expect(dumpsInFolder()).toBe(0);

    await page.goto(`${shop().path}/backups`);
    await expect(page.getByRole("row").filter({ hasText: "Manual" }).first()).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: "Folder" })).toHaveCount(0);
  });
});
