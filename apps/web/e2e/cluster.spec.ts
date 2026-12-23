import { execFileSync } from "node:child_process";
import { lookup } from "node:dns/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { createInstance, instanceStatus, instanceTab, newInstanceHydrated, newTeam } from "./helpers";
import { teamPathOf } from "./test-user";

// Runs in the "cluster" project, after "cloud" and before "layout" (T-134): Odoo in the
// cluster Zillsh runs in (decision 0017), on the `cluster` service, never the test server. In a
// team of its own, "Orchard", it adds the cluster, follows its check to Ready, creates an
// instance there, opens it through the cluster's Ingress, stops, starts and removes it, then
// removes the cluster, so it can run again and another team could have the cluster.
// Skipped without the service: dc up -d --wait cluster. With ZILL_E2E_SCREENSHOTS set, it
// photographs what it passes, at 1440 and 390.

const screenshots = process.env.ZILL_E2E_SCREENSHOTS;
const cluster = "k8s";
const name = "orchard";

/** The status the cluster's Ingress answers `path` with under the instance's host name; "000" when nothing answers. */
function statusOf(path: string, hostname = `${name}.zill.test`) {
  try {
    const args = ["-s", "--max-time", "20", "-o", "/dev/null", "-w", "%{http_code}", "-H", `Host: ${hostname}`];
    return execFileSync("curl", [...args, `http://cluster${path}`]).toString();
  } catch {
    return "000";
  }
}

/** Photographs the page in light and dark at both widths, with `part` in the middle, into test-results/<ZILL_E2E_SCREENSHOTS>/. */
async function shoot(page: Page, shot: string, part?: Locator) {
  if (!screenshots) return;
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${scheme}\\b`));
      await page.mouse.move(width - 1, 899); // no hover on what the shot shows
      await page.waitForTimeout(250); // colors change with a 150ms transition
      await part?.evaluate((element) => element.scrollIntoView({ block: "center" }));
      await page.screenshot({ path: `test-results/${screenshots}/${shot}-${width}-${scheme}.png`, animations: "disabled" });
    }
  }
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 1280, height: 720 });
}

/** The page shows nothing of what a cluster lacks: an address, a port, a key, SSH. A page kept hidden doesn't count. */
async function nothingMissing(page: Page, part = page.getByRole("main").filter({ visible: true })) {
  await expect(part).not.toContainText(/null|undefined|SSH|public key|Bootstrap/, { useInnerText: true });
}

test("the cluster is added, and an instance in it created, opened, stopped, started and removed", async ({ page }) => {
  const running = await lookup("cluster").then(
    () => true,
    () => false,
  );
  test.skip(!running, "The cluster service isn't running: dc up -d --wait cluster");
  test.setTimeout(30 * 60_000); // the instance's first database takes about 5 minutes
  await newTeam(page, "Orchard");
  const team = teamPathOf(page.url());
  expect((await page.request.patch(`/api${team}`, { data: { baseDomain: "zill.test" } })).status()).toBe(200);
  const header = page.locator("[data-page-header]").filter({ visible: true });

  await test.step("Add server offers This cluster, marked Preview, with a name alone", async () => {
    await page.goto(`${team}/servers/new`);
    const choice = page.getByRole("radiogroup", { name: "Where" }).getByRole("radio", { name: /^This cluster/ });
    // A click before the page hydrates chooses nothing: choose until it shows.
    await expect(async () => {
      await choice.click();
      await expect(choice).toBeChecked({ timeout: 1_000 });
    }).toPass({ timeout: 30_000 });
    await expect(page.getByRole("textbox", { name: "Host" })).toHaveCount(0);
    await page.getByRole("textbox", { name: "Name", exact: true }).fill(cluster);
    await shoot(page, "add-server");
    await page.getByRole("button", { name: "Add cluster" }).click();
  });

  await test.step("its page: the check ends Ready, with the cluster's versions, and nothing of SSH", async () => {
    await expect(page.getByRole("heading", { level: 1, name: cluster, exact: true })).toBeVisible();
    await expect(header).toContainText("Preview");
    await expect(header.getByText("Ready", { exact: true })).toBeVisible({ timeout: 3 * 60_000 });
    for (const fact of ["Kubernetes", "CloudNativePG", "PostgreSQL"]) {
      await expect(page.locator("dt", { hasText: new RegExp(`^${fact}$`) }).locator("+ dd")).toHaveText(/\d/);
    }
    await expect(header.getByRole("button", { name: "Check again" })).toBeEnabled();
    await expect(page.getByRole("region", { name: "Connection" })).toHaveCount(0);
    await nothingMissing(page);
    await page.reload(); // its runs list, with the check that ended
    await expect(page.getByRole("region", { name: "Runs" }).getByRole("row").filter({ hasText: "cluster_check" })).toContainText("Succeeded");
    await shoot(page, "cluster");
    await page.goto(`${team}/servers`);
    const row = page.getByRole("row").filter({ hasText: cluster });
    await expect(row).toContainText("The cluster Zillsh runs in");
    await nothingMissing(page, row);
    await shoot(page, "servers");
  });

  await test.step("New instance on it asks for the volume's size", async () => {
    await page.goto(`${team}/instances/new`);
    await newInstanceHydrated(page);
    await expect(page.getByRole("combobox", { name: "Server" })).toContainText(cluster);
    await expect(page.getByRole("spinbutton", { name: "Volume size, in GB" })).toHaveValue("10");
    await page.getByRole("textbox", { name: "Name", exact: true }).fill(name);
    await shoot(page, "new-instance", page.getByRole("spinbutton", { name: "Volume size, in GB" }));
    await page.goto(team);
  });

  const instance = await createInstance(page, { name, server: cluster });
  await test.step("it gets to Running, with the tabs it supports, and its site answers through the Ingress", async () => {
    await page.goto(instance.path);
    await instanceStatus(page, "Running", 15);
    await expect(page.getByRole("navigation", { name: "Sections" }).getByRole("link")).toHaveText([
      "Overview",
      "Repositories",
      "History",
      "Database",
      "Settings",
    ]);
    await expect(header.getByRole("link", { name: "Open Odoo" })).toHaveAttribute("href", `http://${name}.zill.test`);
    await expect(page.getByRole("region", { name: "Instance", exact: true })).toContainText("Volume10 GB");
    await nothingMissing(page);
    await expect.poll(() => statusOf("/web/login"), { timeout: 2 * 60_000, intervals: [2_000] }).toBe("200");
    await shoot(page, "instance");
  });

  await test.step("a tab it doesn't have yet says so at its address; Database and Settings show what it has", async () => {
    await page.goto(`${instance.path}/logs`);
    await expect(page.getByText(`Instances in ${cluster} don't have this yet.`).filter({ visible: true })).toBeVisible();
    await instanceTab(page, "Database").click();
    await expect(page.getByRole("textbox", { name: "Connect with kubectl" })).toHaveValue(/^kubectl /);
    await expect(page.getByRole("region", { name: "Size", exact: true })).toHaveCount(0);
    await shoot(page, "instance-database");
    await instanceTab(page, "Settings").click();
    await expect(page.getByText("Off: it can't send any mail.").filter({ visible: true })).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Backup storage" })).toHaveCount(0);
    await shoot(page, "instance-settings", page.getByRole("switch", { name: "Production" }));
  });

  await test.step("stopped, its site answers 503; started, 200", async () => {
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Stop…" }).click();
    await page.getByRole("alertdialog", { name: `Stop ${name}?` }).getByRole("button", { name: "Stop", exact: true }).click();
    await instanceStatus(page, "Stopped", 5);
    await expect.poll(() => statusOf("/web/login"), { timeout: 60_000, intervals: [2_000] }).toBe("503");
    await page.getByRole("region", { name: `${name} is stopped` }).getByRole("button", { name: "Start", exact: true }).click();
    await instanceStatus(page, "Running", 5);
    await expect.poll(() => statusOf("/web/login"), { timeout: 2 * 60_000, intervals: [2_000] }).toBe("200");
  });

  await test.step("removed: nothing to keep or back up first, and its site is gone", async () => {
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Remove instance…" }).click();
    const dialog = page.getByRole("alertdialog", { name: `Remove ${name}?` });
    await expect(dialog).toContainText("and its database and filestore with them.");
    await expect(dialog.getByRole("checkbox")).toHaveCount(0);
    await shoot(page, "instance-remove");
    await dialog.getByRole("button", { name: `Remove ${name}`, exact: true }).click();
    await expect(page).toHaveURL(/\/instances$/);
    const listed = async () => ((await (await page.request.get(`/api${team}/instances`)).json()) as unknown[]).length;
    await expect.poll(listed, { timeout: 5 * 60_000, intervals: [2_000] }).toBe(0);
    await expect.poll(() => statusOf("/web/login"), { timeout: 60_000, intervals: [2_000] }).toBe("404");
  });

  await test.step("the cluster removed from Zillsh", async () => {
    await page.goto(`${team}/servers`);
    await page.getByRole("link", { name: cluster, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: cluster, exact: true })).toBeVisible();
    await header.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Remove cluster…" }).click();
    await page.getByRole("alertdialog", { name: `Remove ${cluster}?` }).getByRole("button", { name: "Remove cluster" }).click();
    await expect(page).toHaveURL(/\/servers$/);
    await expect(page.getByText("No servers yet.").filter({ visible: true })).toBeVisible();
  });
});
