import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { instanceTab, newDeveloper, sharedInstance } from "./helpers";

// Runs in the "domains" project, after "settings": shop's domains runs must not run
// while another playbook runs on the test server. The team goes on Let's Encrypt, with
// T-083's fake certbot on the test server, which issues certificates for the names on
// its allow list and fails the others as Let's Encrypt fails a name not in DNS.
//
// It leaves shop with four domains, for the projects after it: shop.zill.test the
// main one, www.shop.zill.test serving, old.shop.zill.test redirecting, and
// shop.example.test, whose certificate failed. e2e/integrations.spec.ts adds a fifth.

test.describe.configure({ mode: "serial" });

const allowed = ["shop.zill.test", "www.shop.zill.test", "old.shop.zill.test", "temp.shop.zill.test"];
const refused = "shop.example.test";

/** Runs T-083's fake certbot script: install, allow or uninstall. */
function fakeCertbot(...args: string[]) {
  execFileSync("../../infra/ansible/tests/fake-certbot.sh", args);
}

/** A domain's row on the Domains tab. */
function row(page: Page, name: string) {
  return page.getByRole("row").filter({ has: page.getByRole("link", { name, exact: true }) });
}

/** Waits until no domains run is queued or running, so the next change isn't refused as busy. */
async function runEnds(page: Page) {
  await expect(page.locator("[data-domains-run]:visible")).toHaveCount(0, { timeout: 2 * 60_000 });
  await expect(page.getByRole("region", { name: "The last domains run failed" })).toHaveCount(0);
}

/** Add domain, through its dialog. */
async function addDomain(page: Page, name: string) {
  await page.getByRole("button", { name: "Add domain" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a domain to shop" });
  await dialog.getByRole("textbox", { name: "Domain" }).fill(name);
  await dialog.getByRole("button", { name: "Add domain" }).click();
  await expect(dialog).toBeHidden();
}

/** Opens a row's "⋯" and clicks `item`. */
async function rowAction(page: Page, name: string, item: string) {
  await row(page, name).getByRole("button", { name: `Actions for ${name}` }).click();
  await page.getByRole("menuitem", { name: item }).click();
}

const header = (page: Page) => page.locator("[data-page-header]").filter({ visible: true });

test.beforeAll(() => {
  fakeCertbot("install", ...allowed);
});

test("on Let's Encrypt, a domain on the allow list gets its certificate, and the main domain its own", async ({ page }) => {
  test.setTimeout(5 * 60_000);
  const shop = sharedInstance("shop");
  const teamId = shop.path.split("/")[2];

  await test.step("the team gets its certificates from Let's Encrypt", async () => {
    await page.goto(`/teams/${teamId}/settings/general`);
    const email = page.getByRole("textbox", { name: "Let's Encrypt email" });
    const certificates = page.getByRole("combobox", { name: "Certificates" });
    // Until the form has hydrated, choosing doesn't show the email field: choose again.
    await expect(async () => {
      await certificates.selectOption("none");
      await certificates.selectOption("letsencrypt");
      await expect(email).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 60_000 });
    await email.fill("ops@example.com");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Saved.").filter({ visible: true })).toBeVisible();
  });

  await page.goto(shop.path);
  await instanceTab(page, "Domains").click();
  await expect(page.getByRole("heading", { level: 2, name: "Domains" })).toBeVisible();
  // Before: the main domain alone, without a certificate, since the team had none.
  await expect(row(page, "shop.zill.test")).toContainText("Main");
  await expect(row(page, "shop.zill.test")).toContainText("None");

  await addDomain(page, "www.shop.zill.test");
  await expect(row(page, "www.shop.zill.test")).toContainText("Serves");
  await expect(row(page, "www.shop.zill.test")).toContainText(/Expires \w{3} \d{1,2}, \d{4}/, { timeout: 2 * 60_000 });
  await runEnds(page);
  // The run got the missing one of the main domain too, and its URL turned https.
  await expect(row(page, "shop.zill.test")).toContainText(/Expires \w{3} \d{1,2}, \d{4}/);
  await expect(row(page, "www.shop.zill.test").getByRole("link", { name: "www.shop.zill.test" })).toHaveAttribute(
    "href",
    "https://www.shop.zill.test",
  );
  await expect(header(page).getByRole("link", { name: "https://shop.zill.test" })).toBeVisible();

  // Both serve Odoo over HTTPS, each with its own certificate (SNI keeps the name).
  for (const name of ["shop.zill.test", "www.shop.zill.test"]) {
    const login = execFileSync("curl", ["-sk", "--connect-to", `${name}:443:testserver:443`, `https://${name}/web/login`]);
    expect(login.toString(), name).toMatch(/name="login"/);
  }
});

test("a domain off the allow list: its certificate fails with the error, and Check DNS beside it says why", async ({
  page,
}) => {
  test.setTimeout(5 * 60_000);
  await page.goto(`${sharedInstance("shop").path}/domains`);
  await addDomain(page, refused);
  const failed = row(page, refused);
  await expect(failed).toContainText("Failed", { timeout: 2 * 60_000 });
  await expect(failed).toContainText(`DNS problem: NXDOMAIN looking up A for ${refused}`);
  // A failed certificate never fails the run: no banner.
  await runEnds(page);
  // Served over HTTP meanwhile.
  await expect(failed.getByRole("link", { name: refused })).toHaveAttribute("href", `http://${refused}`);

  await failed.getByRole("button", { name: "Check DNS" }).click();
  await expect(failed).toContainText("Not found in DNS", { timeout: 30_000 });
  await expect(failed).toContainText("checked just now");
});

test("making a domain main changes the header's URL; making the first one main again puts it back", async ({ page }) => {
  test.setTimeout(5 * 60_000);
  await page.goto(`${sharedInstance("shop").path}/domains`);

  await rowAction(page, "www.shop.zill.test", "Make main");
  await expect(header(page).getByRole("link", { name: "https://www.shop.zill.test" })).toBeVisible();
  await expect(row(page, "www.shop.zill.test")).toContainText("Main");
  await expect(row(page, "shop.zill.test")).toContainText("Serves");
  await runEnds(page);

  await rowAction(page, "shop.zill.test", "Make main");
  await expect(header(page).getByRole("link", { name: "https://shop.zill.test" })).toBeVisible();
  await expect(row(page, "shop.zill.test")).toContainText("Main");
  await expect(row(page, "www.shop.zill.test")).toContainText("Serves");
  await runEnds(page);
});

test("switching redirect on sends the domain's visitors to the main domain, with the same path", async ({ page }) => {
  test.setTimeout(5 * 60_000);
  await page.goto(`${sharedInstance("shop").path}/domains`);
  await addDomain(page, "old.shop.zill.test");
  await expect(row(page, "old.shop.zill.test")).toContainText(/Expires /, { timeout: 2 * 60_000 });
  await runEnds(page);

  await rowAction(page, "old.shop.zill.test", "Redirect to the main domain");
  await expect(row(page, "old.shop.zill.test")).toContainText("Redirects to the main domain");
  await runEnds(page);
  const answer = execFileSync("curl", [
    ...["-sk", "-o", "/dev/null", "-w", "%{http_code} %{redirect_url}"],
    ...["--connect-to", "old.shop.zill.test:443:testserver:443", "https://old.shop.zill.test/web/login?debug=1"],
  ]);
  expect(answer.toString()).toBe("301 https://shop.zill.test/web/login?debug=1");
});

test("removing a domain asks first, then takes it off the list and the site", async ({ page }) => {
  test.setTimeout(5 * 60_000);
  const shop = sharedInstance("shop");
  // What answers Zillsh's DNS check for the name on the test server: shop's id while the name is shop's.
  const checkAnswer = () =>
    execFileSync("curl", ["-s", "-H", "Host: temp.shop.zill.test", "http://testserver/.well-known/zillsh-check"]).toString();
  await page.goto(`${shop.path}/domains`);
  await addDomain(page, "temp.shop.zill.test");
  await expect(row(page, "temp.shop.zill.test")).toContainText(/Expires /, { timeout: 2 * 60_000 });
  await runEnds(page);
  expect(checkAnswer()).toBe(shop.id);

  await rowAction(page, "temp.shop.zill.test", "Remove…");
  const confirm = page.getByRole("alertdialog", { name: "Remove temp.shop.zill.test?" });
  await expect(confirm).toContainText("its certificate is deleted from the server");
  await confirm.getByRole("button", { name: "Remove domain" }).click();
  await expect(row(page, "temp.shop.zill.test")).toHaveCount(0);
  await runEnds(page);
  // Its site is gone: Nginx's default site answers for the name now, not shop.
  await expect.poll(checkAnswer, { timeout: 30_000 }).not.toBe(shop.id);
  await expect(page.getByRole("heading", { level: 2, name: "Domains" }).locator("..")).toContainText("4");
});

test("a developer sees the domains, adds and changes nothing, and may check DNS", async ({ page, browser }) => {
  const shop = sharedInstance("shop");
  await page.goto(shop.path);
  const teamId = shop.path.split("/")[2];
  const developer = await newDeveloper(page, browser, teamId, { name: "Del Domains", email: "del@example.com" });
  const devPage = await developer.newPage();
  await devPage.goto(`${shop.path}/domains`);
  await expect(row(devPage, "shop.zill.test")).toContainText("Main");
  await expect(row(devPage, refused)).toContainText("Failed");
  await expect(devPage.getByRole("button", { name: "Add domain" })).toHaveCount(0);
  for (const name of ["shop.zill.test", "www.shop.zill.test"]) {
    await row(devPage, name).getByRole("button", { name: `Actions for ${name}` }).click();
    await expect(devPage.getByRole("menuitem")).toHaveText(["Check DNS"]);
    await devPage.keyboard.press("Escape");
    await expect(devPage.getByRole("menu")).toHaveCount(0);
  }
  await developer.close();
});
