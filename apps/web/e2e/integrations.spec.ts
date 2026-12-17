import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { instanceTab, sharedInstance } from "./helpers";

// Runs in the "integrations" project, after "domains" (T-105): Ops is on Let's Encrypt with
// T-083's fake certbot on the test server, and shop's domains run must not run while another
// playbook runs there. It adds the dev Cloudflare token, which T-103's fake API knows, with
// one zone, cf.zill.test; gets a domain in that zone its certificate through Cloudflare's DNS;
// and removes the token. It leaves Ops without a token, and shop with a fifth domain,
// shop.cf.zill.test, whose certificate says "via Cloudflare DNS".

const token = process.env.ZILL_DEV_CLOUDFLARE_TOKEN ?? "";
const zone = process.env.ZILL_DEV_CLOUDFLARE_ZONE ?? "cf.zill.test";
const name = `shop.${zone}`;

/** Runs T-083's fake certbot script: allow or log, here. */
function fakeCertbot(...args: string[]) {
  return execFileSync("../../infra/ansible/tests/fake-certbot.sh", args).toString();
}

/** A domain's row on the Domains tab. */
function row(page: Page, domain: string) {
  return page.getByRole("row").filter({ has: page.getByRole("link", { name: domain, exact: true }) });
}

test("a Cloudflare token: added, its zone listed, a domain in it proven through Cloudflare's DNS, then removed", async ({
  page,
}) => {
  test.setTimeout(5 * 60_000);
  expect(token, "ZILL_DEV_CLOUDFLARE_TOKEN, from compose.dev.yml's x-dev-cloudflare").not.toBe("");
  const shop = sharedInstance("shop");
  const teamId = shop.path.split("/")[2];
  // The fake certbot issues the names on its allow list only, by their full names: those
  // e2e/domains.spec.ts leaves on shop, and this one.
  fakeCertbot("allow", "shop.zill.test", "www.shop.zill.test", "old.shop.zill.test", name);
  const cloudflare = page.getByRole("region", { name: "Cloudflare" });

  await test.step("Settings → Integrations, without a token, says what one needs", async () => {
    await page.goto(`/teams/${teamId}/settings/general`);
    await page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "Integrations" }).click();
    await expect(page).toHaveURL(/\/settings\/integrations$/);
    await expect(cloudflare).toContainText("Zone → DNS → Edit");
  });

  await test.step("adds the dev token, which passes its test and sees cf.zill.test", async () => {
    await cloudflare.getByRole("button", { name: "Add token" }).click();
    const dialog = page.getByRole("dialog", { name: "Add a Cloudflare token" });
    await dialog.getByLabel("Token", { exact: true }).fill(token);
    await dialog.getByRole("button", { name: "Add token" }).click();
    await expect(dialog).toBeHidden();
    await expect(cloudflare).toContainText("Stored");
    await expect(cloudflare).toContainText("Passed");
    await expect(cloudflare.getByRole("list", { name: "Zones" })).toHaveText(zone);
  });

  await test.step(`adds ${name} to shop, and its certificate comes through Cloudflare's DNS`, async () => {
    await page.goto(shop.path);
    await instanceTab(page, "Domains").click();
    await expect(page.getByRole("heading", { level: 2, name: "Domains" })).toBeVisible();
    await page.getByRole("button", { name: "Add domain" }).click();
    const dialog = page.getByRole("dialog", { name: "Add a domain to shop" });
    await dialog.getByRole("textbox", { name: "Domain" }).fill(name);
    await dialog.getByRole("button", { name: "Add domain" }).click();
    await expect(dialog).toBeHidden();
    await expect(row(page, name)).toContainText(/Expires \w{3} \d{1,2}, \d{4}/, { timeout: 2 * 60_000 });
    await expect(row(page, name)).toContainText("via Cloudflare DNS");
    // The run ends before the token goes, and before the next project's playbooks.
    await expect(page.locator("[data-domains-run]:visible")).toHaveCount(0, { timeout: 2 * 60_000 });
    expect(fakeCertbot("log")).toContain(`issued ${name} by dns-cloudflare`);
  });

  await test.step("removes the token, after asking", async () => {
    await page.goto(`/teams/${teamId}/settings/integrations`);
    await cloudflare.getByRole("button", { name: "More actions for Cloudflare" }).click();
    await page.getByRole("menuitem", { name: "Remove…" }).click();
    const confirm = page.getByRole("alertdialog", { name: "Remove the Cloudflare token?" });
    await confirm.getByRole("button", { name: "Remove token" }).click();
    await expect(confirm).toBeHidden();
    await expect(cloudflare.getByRole("button", { name: "Add token" })).toBeVisible();
    await expect(cloudflare).not.toContainText("Stored");
  });
});
