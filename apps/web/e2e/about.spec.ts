import { expect, test, type Page } from "@playwright/test";
import { mockUpdate, updateAvailable, updaterStatus, type UpdateAnswer } from "./helpers";
import { teamUrl } from "./test-user";

// The About page (T-096): its entry in the sidebar's Team group, the version line, Copy
// and both builds' licenses. When ZILL_E2E_SCREENSHOTS names a folder under
// test-results/, also its screenshots at 1440 and 768, light and dark.

// The clipboard is only for a secure context, which http://web:3000 is not: this flag
// makes it one. Chromium's headless shell, Playwright's default, ignores the flag; the
// full Chromium, in the same image, honors it.
test.use({
  channel: "chromium",
  launchOptions: { args: [`--unsafely-treat-insecure-origin-as-secure=${process.env.ZILL_E2E_BASE_URL}`] },
});

const folder = process.env.ZILL_E2E_SCREENSHOTS;
const about = (page: Page) => page.locator("#sidebar").getByRole("navigation", { name: "Main" }).getByRole("link", { name: "About" });

/** Clicks Copy, again until the page has hydrated, and reads what it put on the clipboard. */
async function copySystemInfo(page: Page) {
  expect(await page.evaluate(() => window.isSecureContext)).toBe(true);
  const copy = page.getByRole("region", { name: "System info" }).getByRole("button", { name: "Copy system info" });
  await expect(async () => {
    await copy.click();
    await expect(copy).toHaveText("Copied", { timeout: 1_000 });
  }).toPass({ timeout: 30_000 });
  return page.evaluate(() => navigator.clipboard.readText());
}

test("About opens from the sidebar's Team group: the version line, Copy, and both builds' licenses", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  await expect(page).toHaveURL(teamUrl);
  await about(page).click();
  await expect(page).toHaveURL(/\/teams\/[0-9a-f-]{36}\/about$/);
  await expect(about(page)).toHaveAttribute("aria-current", "page");
  await expect(page.locator("[data-page-header]").getByRole("heading", { level: 1, name: "About" })).toBeVisible();
  // "0.1.0 · a5c1cd1 · built 13 Dec 2026" from a build; next dev has neither.
  const zillsh = page.getByRole("region", { name: "Zillsh" });
  await expect(zillsh.getByText(/^\d+\.\d+\.\d+ · (development|[0-9a-f]{7,40} · built \d{1,2} [A-Z][a-z]{2} \d{4})$/)).toBeVisible();

  const copied = await copySystemInfo(page);
  expect(copied).toMatch(/^Zillsh: \d+\.\d+\.\d+\nCommit: \S+\n/);
  expect(copied).toMatch(/\nInstall: Development\nNode\.js: [\d.]+\nPostgreSQL: [\d.]+\nRedis: [\d.]+\nansible-core: [\d.]+\n/);
  expect(copied).toMatch(/\nServers: \d+\nInstances: \d+$/);

  // Folded until opened; the dashboard's packages and the API's in one list.
  const licenses = page.getByRole("region", { name: "Licenses" });
  const list = licenses.getByRole("list", { name: "Third-party packages" });
  await expect(list).toBeHidden();
  await licenses.getByText("Third-party packages").click();
  const search = licenses.getByRole("searchbox", { name: "Search packages" });
  for (const [name, part] of [
    ["next", "Dashboard"],
    ["@nestjs/core", "API"],
  ]) {
    await search.fill(name);
    await expect(list.getByRole("listitem").filter({ hasText: new RegExp(`^${name} \\d`) })).toContainText(part);
  }
  await licenses.locator("summary", { hasText: /^MIT License$/ }).click();
  await expect(licenses.getByText(/Permission is hereby granted, free of charge/)).toBeVisible();

  // Outside a team, from /teams: the same page, without a team's counts.
  await page.goto("/teams");
  await about(page).click();
  await expect(page).toHaveURL(/\/about$/);
  expect(await copySystemInfo(page)).not.toContain("Servers:");
});

// Zillsh's own update (T-101). The dev stack has no updater (ZILL_UPDATE_DIR) and no
// check (ZILL_REPO_URL), so the page says nothing about updates there; the rest is
// shown through GET and POST /api/about/update answered in the browser (mockUpdate).

test("in development: no updater and no check, so nothing about updates, and no Update", async ({ page }) => {
  const update = await (await page.request.get("/api/about/update")).json();
  expect(update).toMatchObject({ latest: null, updateAvailable: null, updatable: false, mayUpdate: true, status: null });
  const read = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/about/update");
  await page.goto("/about");
  const zillsh = page.getByRole("region", { name: "Zillsh" });
  await expect(zillsh.getByText(/^\d+\.\d+\.\d+ · /)).toBeVisible();
  // Once the dashboard has read it and rendered: nothing about updates.
  expect((await read).status()).toBe(200);
  await page.waitForTimeout(1_000);
  await expect(zillsh.getByText(/Update available|Up to date|first account/)).toHaveCount(0);
  await expect(page.locator("[data-page-actions]")).toHaveCount(0);
});

test("Update, answered in the browser: the release, Update in the header and ⌘K, its dialog, and the banner to the end", async ({
  page,
}) => {
  let now: UpdateAnswer = { ...updateAvailable };
  const update = await mockUpdate(page, () => now);
  await page.goto("/about");
  const zillsh = page.getByRole("region", { name: "Zillsh" });
  await expect(zillsh.getByText("Update available: v0.2.0")).toBeVisible();
  await expect(zillsh.getByRole("link", { name: "Changelog" })).toHaveAttribute(
    "href",
    "https://github.com/herawais/zillsh/blob/v0.2.0/CHANGELOG.md",
  );
  await expect(zillsh.getByText(/first account/)).toHaveCount(0);

  const button = page.locator("[data-page-actions]:visible").getByRole("button", { name: "Update to v0.2.0" });
  await expect(button).toBeEnabled();
  await page.keyboard.press("ControlOrMeta+k");
  const menu = page.getByRole("dialog", { name: "Command menu" });
  await expect(menu.getByRole("option", { name: /^Update to v0\.2\.0/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();

  await button.click();
  const dialog = page.getByRole("alertdialog", { name: "Update Zillsh to v0.2.0?" });
  await expect(dialog).toContainText(
    "Zillsh's database is backed up, the new release is built, and Zillsh restarts. The dashboard is unavailable for a few minutes meanwhile. Your managed servers and their instances keep running.",
  );
  await dialog.getByRole("button", { name: "Update", exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(update.posted).toEqual([{ version: "v0.2.0" }]);
  const updating = page.getByRole("region", { name: "Updating to v0.2.0…" });
  await expect(updating).toBeVisible();
  await expect(button).toBeDisabled();

  // Zillsh restarts: the calls fail, and the banner stays as it is.
  now = "down";
  const failed = update.failed;
  await expect.poll(() => update.failed - failed, { timeout: 20_000 }).toBeGreaterThanOrEqual(2);
  await expect(updating).toBeVisible();
  await expect(button).toBeDisabled();

  // Back, on the new release, which hasn't checked for a newer one yet.
  now = {
    ...updateAvailable,
    version: "0.2.0",
    latest: null,
    checkedAt: null,
    updateAvailable: null,
    status: updaterStatus("succeeded", "Updated from v0.1.0 to v0.2.0."),
  };
  const done = page.getByRole("region", { name: "Updated to v0.2.0" });
  await expect(done).toContainText("Updated from v0.1.0 to v0.2.0.");
  await expect(done.getByRole("button", { name: "Reload" })).toBeVisible();
  await expect(updating).toHaveCount(0);
  await expect(button).toHaveCount(0);
});

test("answered in the browser: an owner who isn't the first account sees the release, whom to ask, and no Update", async ({
  page,
}) => {
  await mockUpdate(page, () => ({ ...updateAvailable, mayUpdate: false }));
  await page.goto("/about");
  const zillsh = page.getByRole("region", { name: "Zillsh" });
  await expect(zillsh.getByText("Update available: v0.2.0")).toBeVisible();
  await expect(zillsh.getByText("Ask the first account, the one that set Zillsh up, to update.")).toBeVisible();
  await expect(page.locator("[data-page-actions]")).toHaveCount(0);
});

test("screenshots, at 1440 and 768, light and dark", async ({ page }) => {
  test.skip(!folder, "Set ZILL_E2E_SCREENSHOTS to the folder to save them in");
  await page.goto("/");
  await expect(page).toHaveURL(teamUrl);
  await about(page).click();
  await expect(page.getByRole("region", { name: "System info" })).toBeVisible();
  for (const width of [1440, 768]) {
    await page.setViewportSize({ width, height: 900 });
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme }); // the theme follows the system's by default
      await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${scheme}\\b`));
      await page.mouse.move(width - 1, 899); // no hover on what the shot shows
      await page.waitForTimeout(250); // colors change with a 150ms transition
      await page.screenshot({ path: `test-results/${folder}/about-${width}-${scheme}.png`, animations: "disabled" });
    }
  }
  // With its packages open, searched.
  await page.setViewportSize({ width: 1440, height: 900 });
  const licenses = page.getByRole("region", { name: "Licenses" });
  await licenses.getByText("Third-party packages").click();
  await licenses.getByRole("searchbox", { name: "Search packages" }).fill("nest");
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${scheme}\\b`));
    await page.waitForTimeout(250);
    await page.screenshot({ path: `test-results/${folder}/about-packages-1440-${scheme}.png`, fullPage: true, animations: "disabled" });
  }
});
