import { expect, test, type Page, type Route } from "@playwright/test";
import {
  fillCreateServer,
  instanceStatus,
  longestRemoval,
  mockUpdate,
  newInstanceHydrated,
  odooError,
  sharedInstance,
  updateAvailable,
  updaterStatus,
  type UpdateAnswer,
} from "./helpers";
import { fileNameOf, firstRowLink, openPage, pagesToWalk, teamPath } from "./pages";
import { admin, firstTeam, teamPathOf } from "./test-user";

// Screenshots of every page e2e/layout.spec.ts walks, in light and dark at 1440×900,
// the Instances list at 768 and at 390, the command menu and the shortcuts dialog
// open on shop's page, and the top bar's bell and user menu open, for a design review. Skipped unless
// ZILL_E2E_SCREENSHOTS names the folder under test-results/ to save them in. Run it
// after the full suite, while its stack still has its data, on its own, so no later
// run clears test-results/:
//
//   dc run --rm -e ZILL_E2E_SCREENSHOTS=T-076 e2e npx playwright test --project screenshots --no-deps

const folder = process.env.ZILL_E2E_SCREENSHOTS;

/**
 * Shoots the page in light and dark at `width`, into test-results/<folder>/<name>-<width>-<scheme>.png;
 * the whole page, beyond the window's height, when `fullPage`.
 */
async function shootBoth(page: Page, name: string, width: number, fullPage = false) {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${scheme}\\b`));
    await page.mouse.move(width - 1, 899);
    await page.waitForTimeout(250);
    await page.screenshot({
      path: `test-results/${folder}/${name}-${width}-${scheme}.png`,
      animations: "disabled",
      fullPage,
    });
  }
}

test("every page, light and dark", async ({ page }) => {
  test.skip(!folder, "Set ZILL_E2E_SCREENSHOTS to the folder to save them in");
  test.setTimeout(30 * 60_000);
  page.on("dialog", (dialog) => void dialog.accept());

  const shoot = async (name: string, width: number) => {
    // The sidebar's counts load after the page.
    const sections = page.locator("#sidebar").getByRole("navigation", { name: "Main" });
    if ((await sections.getByRole("link", { name: /^Instances/ }).count()) > 0) {
      await expect(sections.getByRole("link", { name: /^Instances/ })).toHaveText(/\d/);
    }
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme }); // the theme follows the system's by default
      await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${scheme}\\b`));
      await page.mouse.move(width - 1, 899); // no hover on what the shot shows
      await page.waitForTimeout(250); // colors change with a 150ms transition
      await page.screenshot({ path: `test-results/${folder}/${name}-${width}-${scheme}.png`, animations: "disabled" });
    }
  };

  const entries = await pagesToWalk(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const { name, path, prepare } of entries) {
    await test.step(name, async () => {
      await page.emulateMedia({ colorScheme: "light" });
      await openPage(page, path);
      if (prepare) await prepare(page);
      await expect(page.getByLabel("Loading activity")).toHaveCount(0);
      await shoot(fileNameOf(name), 1440);
    });
  }

  await test.step("The command menu and the keyboard shortcuts, on shop's page", async () => {
    await openPage(page, sharedInstance("shop").path);
    await page.keyboard.press("ControlOrMeta+k");
    const menu = page.getByRole("dialog", { name: "Command menu" });
    await expect(menu.locator("[cmdk-group-heading]").first()).toHaveText("Actions");
    await expect(menu.locator("[cmdk-group-heading]", { hasText: "Servers" })).toHaveCount(1);
    await shoot("command-menu", 1440);
    // A search: servers with their status glyphs, and teams.
    await menu.getByRole("combobox").fill("web");
    await expect(menu.getByRole("option", { name: /^web-1/ })).toBeVisible();
    await shoot("command-menu-search", 1440);
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await page.keyboard.press("?");
    await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
    await shoot("keyboard-shortcuts", 1440);
    await page.keyboard.press("Escape");
  });

  await test.step("The top bar's bell and user menu, open on the Overview", async () => {
    await openPage(page, entries.find((entry) => entry.name === "Overview")!.path);
    const topBar = page.getByRole("banner", { name: "Top bar" });
    await topBar.getByRole("button", { name: /^Notifications/ }).click();
    await expect(page.getByRole("dialog", { name: "Notifications" })).toBeVisible();
    await shoot("notifications-open", 1440);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Notifications" })).toBeHidden();
    await topBar.getByRole("button", { name: admin.name }).click();
    await expect(page.getByRole("menuitem", { name: "Log out" })).toBeVisible();
    await shoot("user-menu-open", 1440);
    await page.keyboard.press("Escape");
  });

  await test.step("Instances, as a list, at 768, then at 390, where the search is an icon", async () => {
    const instances = entries.find((entry) => entry.name === "Instances, as a list")!.path;
    await page.setViewportSize({ width: 768, height: 900 });
    await openPage(page, instances);
    await shoot("instances-as-a-list", 768);
    await page.setViewportSize({ width: 390, height: 900 });
    await openPage(page, instances);
    await shoot("instances-as-a-list", 390);
  });
});

// T-097's: the login page, logged out, in light and dark at 1440, for the green primary
// beside "every page". Run with it:
//
//   dc run --rm -e ZILL_E2E_SCREENSHOTS=T-097 e2e npx playwright test --project screenshots --no-deps -g "every page|login page"
test.describe("without a session", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("the login page, light and dark, at 1440", async ({ page }) => {
    test.skip(!folder, "Set ZILL_E2E_SCREENSHOTS to the folder to save them in");
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/login");
    // Enabled once hydrated: the primary button at its full color.
    await expect(page.getByRole("button", { name: "Log in" })).toBeEnabled();
    await shootBoth(page, "login", 1440);
  });
});

// T-082's: the server edit form with a new host's warnings, on web-1 in Ops; an attached
// repository's branch list, on shop's sample_addons; the failure banners with Retry, on
// watch (e2e/monitoring.spec.ts), whose last update failed, and pulse-server
// (e2e/live.spec.ts), whose bootstrap failed. Each at 1440 and 768. Run on its own:
//
//   dc run --rm -e ZILL_E2E_SCREENSHOTS=T-082 e2e npx playwright test --project screenshots --no-deps -g "edit form"
test("the server edit form, a repository's branch list and the failure banners, at 1440 and 768", async ({ page }) => {
  test.skip(!folder, "Set ZILL_E2E_SCREENSHOTS to the folder to save them in");
  test.setTimeout(10 * 60_000);
  const ops = await teamPath(page, firstTeam);
  const server = await firstRowLink(page, `${ops}/servers`);
  const watch = await firstRowLink(page, `${await teamPath(page, "Watch")}/instances`);
  const pulse = await firstRowLink(page, `${await teamPath(page, "Pulse")}/servers`);

  for (const width of [1440, 768]) {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: "light" });

    await test.step(`the server edit form, at ${width}`, async () => {
      await openPage(page, server);
      await page.locator("[data-page-actions]:visible").getByRole("button", { name: "Edit" }).click();
      const dialog = page.getByRole("dialog", { name: /^Edit / });
      await dialog.getByRole("textbox", { name: "Host" }).fill("203.0.113.10");
      await expect(dialog.getByRole("status")).toBeVisible();
      await shootBoth(page, "server-edit", width);
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    });

    await test.step(`a repository's branch list, at ${width}`, async () => {
      await openPage(page, `${sharedInstance("shop").path}/repositories`);
      await page.getByRole("button", { name: /^Actions for .*sample_addons/ }).click();
      await page.getByRole("menuitem", { name: "Edit…" }).click();
      const dialog = page.getByRole("dialog", { name: /^Edit / });
      await expect(dialog.getByRole("combobox", { name: "Branch" })).toBeVisible();
      await shootBoth(page, "branch-list", width);
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    });

    await test.step(`the failure banners, at ${width}`, async () => {
      await openPage(page, watch);
      await expect(page.getByRole("region", { name: "The last update failed" })).toBeVisible();
      await shootBoth(page, "retry-banner-instance", width);
      await openPage(page, pulse);
      await expect(page.getByRole("region", { name: "The last bootstrap failed" })).toBeVisible();
      await shootBoth(page, "retry-banner-server", width);
    });
  }
});

// T-085's: shop's Domains tab as e2e/domains.spec.ts leaves it (the main domain, one
// serving, one redirecting, and one whose certificate failed; and, after
// e2e/integrations.spec.ts, one through Cloudflare's DNS), and its Add dialog, each
// at 1440 and 768. Run on its own:
//
//   dc run --rm -e ZILL_E2E_SCREENSHOTS=T-085 e2e npx playwright test --project screenshots --no-deps -g "Domains tab"
test("the Domains tab and its Add dialog, at 1440 and 768", async ({ page }) => {
  test.skip(!folder, "Set ZILL_E2E_SCREENSHOTS to the folder to save them in");
  test.setTimeout(10 * 60_000);
  const domains = `${sharedInstance("shop").path}/domains`;

  for (const width of [1440, 768]) {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: "light" });

    await test.step(`the Domains tab, at ${width}`, async () => {
      await openPage(page, domains);
      await expect(page.getByRole("row").filter({ hasText: "Redirects to the main domain" })).toBeVisible();
      await expect(page.getByRole("row").filter({ hasText: "DNS problem" })).toBeVisible();
      await shootBoth(page, "domains", width);
    });

    await test.step(`Add domain, at ${width}`, async () => {
      await page.getByRole("button", { name: "Add domain" }).click();
      const dialog = page.getByRole("dialog", { name: "Add a domain to shop" });
      await dialog.getByRole("textbox", { name: "Domain" }).fill("shop.example.com");
      await shootBoth(page, "domains-add", width);
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    });
  }
});

// T-105's: Ops' Settings → Integrations without a token, its add dialog, and with the
// dev token; then shop's Domains tab with e2e/integrations.spec.ts's certificate "via
// Cloudflare DNS". Light and dark at 1440. It adds the token, then removes it, as the
// spec leaves Ops. Run on its own:
//
//   dc run --rm -e ZILL_E2E_SCREENSHOTS=T-105 e2e npx playwright test --project screenshots --no-deps -g "Integrations"
test("Integrations without a token, its add dialog and with one, and a certificate via Cloudflare DNS", async ({ page }) => {
  test.skip(!folder, "Set ZILL_E2E_SCREENSHOTS to the folder to save them in");
  test.setTimeout(10 * 60_000);
  const shop = sharedInstance("shop");
  const team = `/teams/${shop.path.split("/")[2]}`;
  const cloudflare = page.getByRole("region", { name: "Cloudflare" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: "light" });

  await test.step("Integrations without a token", async () => {
    await openPage(page, `${team}/settings/integrations`);
    await expect(cloudflare.getByRole("button", { name: "Add token" })).toBeEnabled();
    await shootBoth(page, "integrations-none", 1440);
  });

  await test.step("Add token, the dev token typed", async () => {
    await cloudflare.getByRole("button", { name: "Add token" }).click();
    const dialog = page.getByRole("dialog", { name: "Add a Cloudflare token" });
    await dialog.getByLabel("Token", { exact: true }).fill(process.env.ZILL_DEV_CLOUDFLARE_TOKEN ?? "");
    await shootBoth(page, "integrations-add", 1440);
    await dialog.getByRole("button", { name: "Add token" }).click();
    await expect(dialog).toBeHidden();
  });

  await test.step("Integrations with the token", async () => {
    await expect(cloudflare.getByRole("list", { name: "Zones" })).toHaveText("cf.zill.test");
    await shootBoth(page, "integrations-cloudflare", 1440);
  });
  expect((await page.request.delete(`/api${team}/integrations/cloudflare`)).status()).toBe(204);

  await test.step("shop's Domains tab, with a certificate via Cloudflare DNS", async () => {
    await openPage(page, `${shop.path}/domains`);
    await expect(page.getByRole("row").filter({ hasText: "via Cloudflare DNS" })).toBeVisible();
    await shootBoth(page, "domains-cloudflare", 1440);
  });
});

// T-090's: shop's Database tab, with e2e/instance-tools.spec.ts's reading; its log with
// an error highlighted; the removal dialog over shop, production; and shop stopped,
// then started again. Each at 1440 and 768. Run on its own:
//
//   dc run --rm -e ZILL_E2E_SCREENSHOTS=T-090 e2e npx playwright test --project screenshots --no-deps -g "Database tab"
test("the Database tab, the log with an error, the removal dialog and a stopped instance, at 1440 and 768", async ({
  page,
}) => {
  test.skip(!folder, "Set ZILL_E2E_SCREENSHOTS to the folder to save them in");
  test.setTimeout(15 * 60_000);
  const shop = sharedInstance("shop");
  const api = `/api/teams/${shop.path.split("/")[2]}/instances/${shop.id}`;
  const { url } = (await (await page.request.get(api)).json()) as { url: string };
  // A fresh error, among the newest lines the log shows.
  odooError(url, shop.id, shop.adminPassword, `zill_e2e_screenshot_${Date.now()}`);

  for (const width of [1440, 768]) {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: "light" });

    await test.step(`the Database tab, at ${width}`, async () => {
      await openPage(page, `${shop.path}/database`);
      await expect(page.getByRole("figure", { name: "Database" })).toBeVisible();
      await shootBoth(page, "database", width);
    });

    await test.step(`the log with an error highlighted, at ${width}`, async () => {
      await openPage(page, `${shop.path}/logs`);
      const log = page.getByRole("log", { name: "Odoo log" });
      await expect(log).toContainText("Exception during request handling.");
      await page.keyboard.press("Shift+N");
      await expect(log.locator("[data-current]")).toBeVisible();
      await shootBoth(page, "log-error", width);
    });

    await test.step(`the removal dialog, at ${width}`, async () => {
      await openPage(page, shop.path);
      await page.getByRole("button", { name: "More actions" }).click();
      await page.getByRole("menuitem", { name: "Remove instance…" }).click();
      const dialog = page.getByRole("alertdialog", { name: "Remove shop?" });
      await expect(dialog.getByRole("checkbox", { name: "Take a final backup first" })).toBeVisible();
      await shootBoth(page, "remove-dialog", width);
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await expect(dialog).toBeHidden();
    });
  }

  await test.step("shop stopped, at 1440 and 768, then started again", async () => {
    expect((await page.request.post(`${api}/stop`)).status()).toBe(202);
    await page.setViewportSize({ width: 1440, height: 900 });
    await openPage(page, shop.path);
    await instanceStatus(page, "Stopped", 5);
    for (const width of [1440, 768]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(page.getByRole("region", { name: "shop is stopped" })).toBeVisible();
      await shootBoth(page, "stopped", width);
    }
    expect((await page.request.post(`${api}/start`)).status()).toBe(202);
    await instanceStatus(page, "Running", 5);
  });
});

// T-094's: Ops's Settings → Backup storages, with e2e/backups.spec.ts's S3 storage, the
// default, and an SFTP storage and a folder on shop's server it adds through the API; the
// Add storage dialog for each kind; and shop's storage picker. Each at 1440 and 768. It
// removes what it added. Run on its own:
//
//   dc run --rm -e ZILL_E2E_SCREENSHOTS=T-094 e2e npx playwright test --project screenshots --no-deps -g "Backup storages"
test("Backup storages, the Add storage dialog of each kind and an instance's storage picker, at 1440 and 768", async ({
  page,
}) => {
  test.skip(!folder, "Set ZILL_E2E_SCREENSHOTS to the folder to save them in");
  test.setTimeout(15 * 60_000);
  const shop = sharedInstance("shop");
  const team = `/teams/${shop.path.split("/")[2]}`;
  const storages = `/api${team}/backup-storages`;
  const { serverId } = (await (await page.request.get(`/api${team}/instances/${shop.id}`)).json()) as {
    serverId: string;
  };
  type Listed = { id: string; name: string; status: string };
  const list = async () => (await (await page.request.get(storages)).json()) as Listed[];
  const added: string[] = [];
  for (const data of [
    {
      name: "Box",
      kind: "sftp",
      sftp: { host: "u1.your-storagebox.de", port: 23, user: "u1", path: "backups" },
      keepDaily: 14,
    },
    { name: "Folder", kind: "server_folder", serverFolder: { serverId, folder: "/srv/zillsh-backups" } },
  ]) {
    const answer = await page.request.post(storages, { data });
    expect(answer.status()).toBe(201);
    added.push(((await answer.json()) as Listed).id);
  }
  await expect(async () => {
    expect((await list()).find((storage) => storage.name === "Folder")?.status).toBe("ready");
  }).toPass({ timeout: 5 * 60_000 });

  for (const width of [1440, 768]) {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: "light" });

    await test.step(`the storages list, at ${width}`, async () => {
      await openPage(page, `${team}/settings/backup-storage`);
      await expect(page.getByRole("row").filter({ hasText: "Folder" })).toContainText("Ready");
      await shootBoth(page, "storages", width);
    });

    for (const [kind, radio, fill] of [
      ["s3", /^S3-compatible/, { Name: "Wasabi", Endpoint: "https://s3.eu-central-2.wasabisys.com", Bucket: "acme-odoo" }],
      ["sftp", /^SFTP/, { Name: "Storage Box", Host: "u1.your-storagebox.de", User: "u1", Path: "backups" }],
      ["server-folder", /^A folder on a server/, { Name: "Backup server", Folder: "/srv/zillsh-backups" }],
    ] as const) {
      await test.step(`Add storage, ${kind}, at ${width}`, async () => {
        await page.getByRole("button", { name: "Add storage" }).click();
        const dialog = page.getByRole("dialog", { name: "Add storage" });
        await dialog.getByRole("radio", { name: radio }).click();
        for (const [label, value] of Object.entries(fill)) {
          await dialog.getByRole("textbox", { name: label, exact: true }).fill(value);
        }
        await shootBoth(page, `storages-add-${kind}`, width);
        await page.keyboard.press("Escape");
        await expect(dialog).toBeHidden();
      });
    }

    await test.step(`shop's storage picker, at ${width}`, async () => {
      await openPage(page, `${shop.path}/settings`);
      const section = page.getByRole("region", { name: "Backups" });
      await section.scrollIntoViewIfNeeded();
      await expect(section.getByRole("combobox", { name: "Backup storage" })).toHaveValue("");
      await shootBoth(page, "storage-picker", width);
    });
  }

  for (const id of added) {
    expect((await page.request.delete(`${storages}/${id}`, { data: { deleteBackups: true } })).ok()).toBe(true);
  }
});

// T-101's: Ops's About page up to date, with an update available, its Update dialog,
// and updating, at 1440. The dev stack has no updater and no check, so GET and POST
// /api/about/update are answered in the browser (mockUpdate). Run on its own:
//
//   dc run --rm -e ZILL_E2E_SCREENSHOTS=T-101 e2e npx playwright test --project screenshots --no-deps -g "About page's update"
test("the About page's update: up to date, available, its dialog, and updating, at 1440", async ({ page }) => {
  test.skip(!folder, "Set ZILL_E2E_SCREENSHOTS to the folder to save them in");
  let now: UpdateAnswer = { ...updateAvailable, latest: "v0.1.0", updateAvailable: false };
  await mockUpdate(page, () => now);
  const about = `${await teamPath(page, firstTeam)}/about`;
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: "light" });
  const zillsh = page.getByRole("region", { name: "Zillsh" });

  await test.step("up to date", async () => {
    await openPage(page, about);
    await expect(zillsh.getByText("Up to date")).toBeVisible();
    await shootBoth(page, "about-up-to-date", 1440);
  });

  await test.step("an update available, and its dialog", async () => {
    now = { ...updateAvailable };
    await openPage(page, about);
    await expect(zillsh.getByText("Update available: v0.2.0")).toBeVisible();
    const update = page.locator("[data-page-actions]:visible").getByRole("button", { name: "Update to v0.2.0" });
    await expect(update).toBeEnabled();
    await shootBoth(page, "about-update-available", 1440);
    await update.click();
    const dialog = page.getByRole("alertdialog", { name: "Update Zillsh to v0.2.0?" });
    await expect(dialog).toBeVisible();
    await shootBoth(page, "about-update-dialog", 1440);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
  });

  await test.step("updating", async () => {
    now = { ...updateAvailable, status: updaterStatus("running", "Backing up Zillsh's database.") };
    await openPage(page, about);
    await expect(page.getByRole("region", { name: "Updating to v0.2.0…" })).toBeVisible();
    await shootBoth(page, "about-updating", 1440);
  });
});

// T-115's: a new team's two steps at 1440: New team with a base domain and Let's Encrypt
// chosen, then its setup with an invite link and a destination added. It creates "Sunrise"
// and deletes it at the end. Run on its own:
//
//   dc run --rm -e ZILL_E2E_SCREENSHOTS=T-115 e2e npx playwright test --project screenshots --no-deps -g "new team's two steps"
test("a new team's two steps: Let's Encrypt chosen, then a link and a destination added, at 1440", async ({ page }) => {
  test.skip(!folder, "Set ZILL_E2E_SCREENSHOTS to the folder to save them in");
  page.on("dialog", (dialog) => void dialog.accept()); // leaving a form with changes asks first
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: "light" });

  await test.step("step 1, with Let's Encrypt chosen", async () => {
    await openPage(page, "/teams/new");
    await expect(page.getByRole("button", { name: "Choose a team" })).toBeEnabled();
    await page.getByRole("textbox", { name: "Team name" }).fill("Sunrise");
    await page.getByRole("textbox", { name: "Base domain" }).fill("odoo.sunrise.test");
    await page.getByRole("combobox", { name: "Certificates" }).selectOption("letsencrypt");
    await page.getByRole("textbox", { name: "Let's Encrypt email" }).fill("ops@sunrise.test");
    await shootBoth(page, "team-setup-step-1", 1440);
  });

  await test.step("step 2, with an invite link and a destination added", async () => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.getByRole("button", { name: "Create team" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Set up Sunrise" })).toBeVisible();
    await page.getByRole("button", { name: "Create invite link" }).click();
    await expect(page.getByRole("textbox", { name: "Invite link" })).toHaveValue(/\/invite\//);
    await page.getByRole("button", { name: "Add destination" }).click();
    const dialog = page.getByRole("dialog", { name: "Add destination" });
    await dialog.getByRole("textbox", { name: "Name" }).fill("#sunrise-alerts");
    await dialog.getByRole("textbox", { name: "URL" }).fill("https://hooks.slack.com/services/T000/B000/x9Qa");
    await dialog.getByRole("button", { name: "Add destination" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("list", { name: "Destinations added" })).toContainText("#sunrise-alerts");
    await shootBoth(page, "team-setup-step-2", 1440);
  });

  const team = teamPathOf(page.url());
  expect((await page.request.delete(`/api${team}`)).status()).toBe(204);
});

// T-120's: New instance with a name typed and Domain filled from it, at 1440; shop's
// Overview under the 58px top bar, at 1440 and 768; and shop's removal dialog with its
// longest label, at 1440 and 390. Nothing is created or removed. Run on its own:
//
//   dc run --rm -e ZILL_E2E_SCREENSHOTS=T-120 e2e npx playwright test --project screenshots --no-deps -g "Domain filled"
test("New instance's Domain filled from its name, the 58px top bar, and the removal dialog's longest label", async ({
  page,
}) => {
  test.skip(!folder, "Set ZILL_E2E_SCREENSHOTS to the folder to save them in");
  test.setTimeout(10 * 60_000);
  page.on("dialog", (dialog) => void dialog.accept()); // leaving New instance with a name typed asks first
  const shop = sharedInstance("shop");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: "light" });

  await test.step("New instance, a name typed and Domain filled, at 1440", async () => {
    await openPage(page, `/teams/${shop.path.split("/")[2]}/instances/new`);
    await newInstanceHydrated(page);
    await page.getByRole("textbox", { name: "Name", exact: true }).fill("crm");
    await expect(page.getByRole("textbox", { name: "Domain", exact: true })).toHaveValue("crm.zill.test");
    await shootBoth(page, "new-instance-domain", 1440);
  });

  for (const width of [1440, 768]) {
    await test.step(`shop's Overview under the top bar, at ${width}`, async () => {
      await page.setViewportSize({ width, height: 900 });
      await openPage(page, shop.path);
      await expect(page.getByRole("banner", { name: "Top bar" }).getByRole("button", { name: /^Notifications/ })).toBeVisible();
      await shootBoth(page, "top-bar", width);
    });
  }

  await test.step("the removal dialog's longest label, at 1440, then at 390", async () => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openPage(page, shop.path);
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Remove instance…" }).click();
    const dialog = page.getByRole("alertdialog", { name: "Remove shop?" });
    await longestRemoval(dialog, "shop");
    await shootBoth(page, "remove-dialog-longest", 1440);
    await page.setViewportSize({ width: 390, height: 900 });
    await shootBoth(page, "remove-dialog-longest", 390);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
  });
});

// T-108's: "Log in as…" on shop's page header; its dialog with shop's users (admin, the demo
// data's second user and its portal user); reading the users, a failed read, and a thousand
// users with long names (those three answered in the browser); each in light and dark at 1440
// and 768. Then at 390 the header's "⋯" with Log in as… first, and the dialog; and watch's
// disabled button with its reason, reached by the keyboard. Nothing changes. Run on its own:
//
//   dc run --rm -e ZILL_E2E_SCREENSHOTS=T-108 e2e npx playwright test --project screenshots --no-deps -g "Log in as"
test("Log in as… on shop's header, and its dialog: read, reading, failed and a thousand users", async ({ page }) => {
  test.skip(!folder, "Set ZILL_E2E_SCREENSHOTS to the folder to save them in");
  test.setTimeout(10 * 60_000);
  const shop = sharedInstance("shop");
  const usersPath = "**/api/teams/*/instances/*/odoo-users";
  const header = page.locator("[data-page-header]:visible");
  const dialog = page.getByRole("dialog", { name: "Log in to shop as…" });
  const openDialog = async () => {
    await header.getByRole("button", { name: "Log in as…" }).click();
    await expect(dialog).toBeVisible();
  };
  const closeDialog = async () => {
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  };
  const long = "Maximilian Alexander von Hohenzollern-Sigmaringen de la Fuente y Arrabal";
  const many = Array.from({ length: 1000 }, (_, index) => ({
    login: index === 0 ? "admin" : index % 5 === 1 ? `${long.toLowerCase().replaceAll(" ", ".")}.${index}@customer-portal.example.com` : `user${index}`,
    name: index === 0 ? "Mitchell Admin" : index % 5 === 1 ? `${long} ${index}` : `User ${String(index).padStart(4, "0")}`,
    kind: index > 600 ? "portal" : "internal",
  }));

  for (const width of [1440, 768]) {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: "light" });

    await test.step(`the header with Log in as…, at ${width}`, async () => {
      await openPage(page, shop.path);
      await expect(header.getByRole("button", { name: "Log in as…" })).toBeEnabled();
      await shootBoth(page, "login-as-header", width);
    });

    await test.step(`the dialog with shop's users, at ${width}`, async () => {
      await openDialog();
      await expect(dialog.getByRole("option", { name: /Joel Willis/ })).toBeVisible({ timeout: 60_000 });
      await shootBoth(page, "login-as-dialog", width);
      await closeDialog();
    });

    await test.step(`reading the users, at ${width}`, async () => {
      const held: Route[] = [];
      await page.route(usersPath, (route) => void held.push(route));
      await openDialog();
      await expect(dialog.getByRole("status")).toHaveText("Reading the users…");
      await shootBoth(page, "login-as-reading", width);
      await closeDialog();
      await page.unroute(usersPath);
      for (const route of held) await route.abort().catch(() => {});
    });

    await test.step(`a failed read, at ${width}`, async () => {
      await page.route(usersPath, (route) =>
        route.fulfill({ status: 503, json: { statusCode: 503, message: "The server did not answer within 15 seconds" } }),
      );
      await openDialog();
      await expect(dialog.getByRole("alert")).toContainText("The server did not answer within 15 seconds");
      await shootBoth(page, "login-as-failed", width);
      await closeDialog();
      await page.unroute(usersPath);
    });

    await test.step(`a thousand users, more in the database, at ${width}`, async () => {
      await page.route(usersPath, (route) => route.fulfill({ json: { users: many, truncated: true } }));
      await openDialog();
      await expect(dialog.getByText(/It has more than 1,000 active users/)).toBeVisible();
      await shootBoth(page, "login-as-many", width);
      await closeDialog();
      await page.unroute(usersPath);
    });
  }

  await test.step("at 390: Log in as… first in the header's ⋯, then the dialog", async () => {
    await page.setViewportSize({ width: 390, height: 900 });
    await page.emulateMedia({ colorScheme: "light" });
    await openPage(page, shop.path);
    await header.getByRole("button", { name: "More actions" }).click();
    await expect(page.getByRole("menuitem").first()).toHaveText("Log in as…");
    await shootBoth(page, "login-as-phone-menu", 390);
    await page.getByRole("menuitem", { name: "Log in as…" }).click();
    await expect(dialog.getByRole("option", { name: /Joel Willis/ })).toBeVisible({ timeout: 60_000 });
    await shootBoth(page, "login-as-dialog", 390);
    await closeDialog();
  });

  await test.step("watch, which can't make a link yet: the reason, reached by the keyboard, at 1440", async () => {
    await page.setViewportSize({ width: 1440, height: 900 }); // first: teamPath uses the sidebar's team switcher
    const watch = await firstRowLink(page, `${await teamPath(page, "Watch")}/instances`);
    await openPage(page, watch);
    await header.getByRole("button", { name: "Update now" }).focus();
    await page.keyboard.press("Tab");
    await expect(page.locator('[data-slot="tooltip-content"][data-open]')).toBeVisible();
    await shootBoth(page, "login-as-disabled", 1440);
  });
});

// T-111's: Ops's Settings → Integrations with Hetzner and DigitalOcean connected; Add
// server's Where, then its Create on Hetzner form filled in; a server created there while it
// is set up and once Ready; and its removal dialog, with "Also delete the machine at
// Hetzner". Light and dark at 1440. It connects both dev tokens, creates the server at the
// fake Hetzner, on cloudserver, then deletes it with its machine and removes both tokens, as
// e2e/cloud-servers.spec.ts leaves Ops. Run on its own, with cloudserver running:
//
//   dc run --rm -e ZILL_E2E_SCREENSHOTS=T-111 e2e npx playwright test --project screenshots --no-deps -g "Hetzner"
test("Integrations with Hetzner and DigitalOcean, Add server's Create form, a created server and its removal", async ({
  page,
}) => {
  test.skip(!folder, "Set ZILL_E2E_SCREENSHOTS to the folder to save them in");
  test.setTimeout(15 * 60_000);
  page.on("dialog", (dialog) => void dialog.accept()); // leaving a form with changes asks first
  const team = await teamPath(page, firstTeam);
  const integrations = `/api${team}/integrations`;
  for (const [provider, token] of [
    ["hetzner", process.env.ZILL_DEV_HETZNER_TOKEN],
    ["digitalocean", process.env.ZILL_DEV_DIGITALOCEAN_TOKEN],
  ]) {
    expect((await page.request.put(`${integrations}/${provider}`, { data: { token } })).status()).toBe(200);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: "light" });
  const name = "web-cloud";

  await test.step("Integrations with both providers", async () => {
    await openPage(page, `${team}/settings/integrations`);
    for (const title of ["Hetzner Cloud", "DigitalOcean"]) {
      await expect(page.getByRole("region", { name: title })).toContainText("Passed");
    }
    await shootBoth(page, "cloud-integrations", 1440, true);
  });

  await test.step("Add server's Where", async () => {
    await openPage(page, `${team}/servers/new`);
    await expect(page.getByRole("radiogroup", { name: "Where" }).getByRole("radio")).toHaveCount(4);
    await shootBoth(page, "cloud-add-server-where", 1440);
  });

  await test.step("Create on Hetzner, filled in", async () => {
    await fillCreateServer(page, team, { provider: "Hetzner", name, region: "fsn1", size: "cpx22" });
    await expect(page.getByRole("button", { name: "Create server" })).toBeEnabled();
    await page.setViewportSize({ width: 1440, height: 1080 }); // the whole form: a full-page shot draws the sticky footer over it
    await shootBoth(page, "cloud-add-server-create", 1440);
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  await test.step("the created server, while it is set up, then Ready", async () => {
    await page.getByRole("button", { name: "Create server" }).click();
    await expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
    await expect(page.getByLabel("Run log").filter({ visible: true })).toContainText("Zillsh:");
    await shootBoth(page, "cloud-server-setting-up", 1440);
    await expect(page.getByText("Ready", { exact: true }).filter({ visible: true })).toBeVisible({ timeout: 10 * 60_000 });
    await page.reload(); // its runs list, both runs in it
    await expect(page.getByRole("region", { name: "Runs" }).getByRole("row").filter({ hasText: "server_create" })).toBeVisible();
    await shootBoth(page, "cloud-server", 1440, true);
  });

  await test.step("its removal dialog, then deleted with its machine", async () => {
    await page.locator("[data-page-actions]").filter({ visible: true }).getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Delete server…" }).click();
    const dialog = page.getByRole("alertdialog", { name: `Delete ${name}?` });
    await expect(dialog.getByRole("checkbox", { name: "Also delete the machine at Hetzner" })).toBeVisible();
    await shootBoth(page, "cloud-remove-dialog", 1440);
    await dialog.getByRole("checkbox", { name: "Also delete the machine at Hetzner" }).click();
    await dialog.getByRole("button", { name: "Delete server and machine" }).click();
    await expect(page).toHaveURL(/\/servers$/);
  });

  for (const provider of ["hetzner", "digitalocean"]) {
    expect((await page.request.delete(`${integrations}/${provider}`)).status()).toBe(204);
  }
});
