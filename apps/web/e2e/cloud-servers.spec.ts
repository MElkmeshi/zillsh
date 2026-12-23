import { lookup } from "node:dns/promises";
import { expect, test } from "@playwright/test";
import { fillCreateServer } from "./helpers";
import { teamPathOf, teamUrl } from "./test-user";

// Runs in the "cloud" project, after "login-as" and before "layout" (T-111). It connects Ops
// to T-109's fake Hetzner and DigitalOcean with their dev tokens, creates a server at Hetzner
// from Add server, which the fake makes as the cloudserver container, follows its creation
// and a real bootstrap there to Ready, deletes it with its machine, and removes both tokens.
// It leaves Ops as it found it, but for Activity's records. The bootstrap runs on cloudserver,
// never on the test server. cloudserver must run, fresh: dc up -d --wait --force-recreate cloudserver.

const tokens = {
  Hetzner: process.env.ZILL_DEV_HETZNER_TOKEN ?? "",
  DigitalOcean: process.env.ZILL_DEV_DIGITALOCEAN_TOKEN ?? "",
};
const hetznerApi = process.env.ZILL_HETZNER_API_URL ?? "";
const name = "web-cloud";

test("a server created at Hetzner: connected, created, Ready, then deleted with its machine", async ({ page }) => {
  test.setTimeout(15 * 60_000); // the bootstrap takes about 1½ minutes with the mirror, up to ten
  expect(tokens.Hetzner, "ZILL_DEV_HETZNER_TOKEN, from compose.dev.yml's x-dev-cloud-providers").not.toBe("");
  expect(tokens.DigitalOcean, "ZILL_DEV_DIGITALOCEAN_TOKEN").not.toBe("");
  await expect(lookup("cloudserver"), "cloudserver isn't running: dc up -d --wait cloudserver").resolves.toBeTruthy();
  await page.goto("/");
  await expect(page).toHaveURL(teamUrl);
  const team = teamPathOf(page.url());

  await test.step("Settings → Integrations: each provider says what its token needs; both dev tokens pass", async () => {
    await page.goto(`${team}/settings/integrations`);
    await expect(page.getByRole("region", { name: "Hetzner Cloud" })).toContainText("a project token with Read & Write");
    await expect(page.getByRole("region", { name: "DigitalOcean" })).toContainText("a personal access token with Write scope");
    for (const [provider, title] of [
      ["Hetzner", "Hetzner Cloud"],
      ["DigitalOcean", "DigitalOcean"],
    ] as const) {
      const section = page.getByRole("region", { name: title });
      await section.getByRole("button", { name: "Add token" }).click();
      const dialog = page.getByRole("dialog", { name: `Add a ${provider} token` });
      await dialog.getByLabel("Token", { exact: true }).fill(tokens[provider]);
      await dialog.getByRole("button", { name: "Add token" }).click();
      await expect(dialog).toBeHidden();
      await expect(section).toContainText("Stored");
      await expect(section).toContainText("Passed");
    }
  });

  await test.step("Add server offers both; Create on Hetzner takes a name, a region and a size", async () => {
    await fillCreateServer(page, team, { provider: "Hetzner", name, region: "fsn1", size: "cpx22" });
    const where = page.getByRole("radiogroup", { name: "Where" });
    await expect(where.getByRole("radio")).toHaveCount(4); // both, This cluster (e2e/cluster.spec.ts) and a server I have
    await expect(where.getByRole("radio", { name: /^Create on DigitalOcean/ })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Host" })).toHaveCount(0);
    await page.getByRole("button", { name: "Create server" }).click();
  });

  await test.step("its page: no host key to confirm; Hetzner, fsn1 and cpx22; created, bootstrapped, Ready", async () => {
    await expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
    await expect(page).toHaveURL(/\/servers\/[0-9a-f-]{36}$/);
    const header = page.locator("[data-page-header]").filter({ visible: true });
    await expect(header.getByRole("definition")).toContainText(["Hetzner", "fsn1", "cpx22"]);
    await expect(page.getByRole("button", { name: "Check connection" })).toHaveCount(0);
    await expect(page.getByText("Ready", { exact: true }).filter({ visible: true })).toBeVisible({ timeout: 10 * 60_000 });
    // Its address once its machine ran, and the facts its bootstrap read.
    await expect(header.getByRole("definition").last()).toHaveText(/^root@[\d.]+:22$/);
    await expect(page.locator("dt", { hasText: /^Ubuntu$/ }).locator("+ dd")).toHaveText(/\d/);
    // Both runs succeeded: the creation, then the bootstrap it queued.
    await page.reload();
    const runs = page.getByRole("region", { name: "Runs" });
    for (const playbook of ["server_create", "server_bootstrap"]) {
      await expect(runs.getByRole("row").filter({ hasText: playbook })).toContainText("Succeeded");
    }
  });

  await test.step("deleted with its machine, which the fake Hetzner no longer has", async () => {
    const serverPath = new URL(page.url()).pathname;
    const server = (await (await page.request.get(`/api${serverPath}`)).json()) as { providerId: string | null };
    expect(server.providerId).toMatch(/^\d+$/);
    await page.locator("[data-page-actions]").filter({ visible: true }).getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Delete server…" }).click();
    const dialog = page.getByRole("alertdialog", { name: `Delete ${name}?` });
    const box = dialog.getByRole("checkbox", { name: "Also delete the machine at Hetzner" });
    await expect(box).not.toBeChecked();
    await expect(dialog).toContainText(`The machine ${server.providerId} and its firewall`);
    await box.click();
    await dialog.getByRole("button", { name: "Delete server and machine" }).click();
    await expect(page).toHaveURL(/\/servers$/);
    await expect(page.getByRole("heading", { level: 1, name: "Servers" })).toBeVisible();
    await expect(page.getByRole("link", { name, exact: true })).toHaveCount(0);
    // Every part was deleted: no toast names what is left.
    await expect(page.getByText(/at Hetzner isn't\.$/)).toHaveCount(0);
    const machine = await fetch(`${hetznerApi}/servers/${server.providerId}`, {
      headers: { Authorization: `Bearer ${tokens.Hetzner}` },
    });
    expect(machine.status).toBe(404);
  });

  await test.step("both tokens removed, as Ops was", async () => {
    await page.goto(`${team}/settings/integrations`);
    for (const [provider, title] of [
      ["Hetzner", "Hetzner Cloud"],
      ["DigitalOcean", "DigitalOcean"],
    ] as const) {
      const section = page.getByRole("region", { name: title });
      await section.getByRole("button", { name: `More actions for ${title}` }).click();
      await page.getByRole("menuitem", { name: "Remove…" }).click();
      const confirm = page.getByRole("alertdialog", { name: `Remove the ${provider} token?` });
      await confirm.getByRole("button", { name: "Remove token" }).click();
      await expect(confirm).toBeHidden();
      await expect(section.getByRole("button", { name: "Add token" })).toBeVisible();
    }
  });
});
