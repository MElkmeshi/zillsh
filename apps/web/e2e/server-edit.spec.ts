import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { addServer, testServerFingerprint, trustAndBootstrap } from "./helpers";
import { teamPathOf, teamUrl } from "./test-user";

// Runs in "chromium", in a team of its own, "Tweak". Zillsh's key is never added to the
// test server, so its bootstraps fail at their SSH login, before they run anything
// there: nothing fights e2e/servers.spec.ts's bootstrap over the package manager.

/** A team of its own; leaves the page on the new team. */
async function newTeam(page: Page, name: string) {
  await page.goto("/teams/new");
  // Type once the form is hydrated: the sidebar's switcher is enabled once it is.
  await expect(page.getByRole("button", { name: "Choose a team" })).toBeEnabled();
  await page.getByRole("textbox", { name: "Team name" }).fill(name);
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page).toHaveURL(teamUrl);
  await expect(page.getByRole("button", { name: `Team ${name}` })).toBeVisible();
}

const NEW_CONNECTION = "Zillsh will ask you to confirm the new host key, then bootstrap again.";
const NEW_ADDRESS = "Each instance's domain must point to the new address in DNS.";

test("a failed bootstrap offers Retry; Edit renames the server, and a new address asks for its host key again", async ({
  page,
}) => {
  test.setTimeout(5 * 60_000);
  await newTeam(page, "Tweak");
  const team = teamPathOf(page.url());
  const banner = page.getByRole("region", { name: "The last bootstrap failed" });
  const header = page.locator("[data-record-header]").filter({ visible: true });
  const edit = page.locator("[data-page-actions]").filter({ visible: true }).getByRole("button", { name: "Edit" });

  await test.step("the bootstrap fails at its login: a banner says where and why, with Retry", async () => {
    await addServer(page, "edit-me", team);
    await trustAndBootstrap(page, "edit-me");
    await expect(banner).toBeVisible({ timeout: 3 * 60_000 });
    // Its first task over SSH (server_bootstrap.yml), where the login is refused.
    await expect(banner).toContainText("at Check the login user can act as root");
    await expect(banner).toContainText("Permission denied");
  });

  await test.step("Retry bootstraps again, which fails again", async () => {
    await banner.getByRole("button", { name: "Retry" }).click();
    await expect(banner).toBeHidden();
    await expect(banner).toBeVisible({ timeout: 3 * 60_000 });
  });

  await test.step("Edit renames it: no warning, and nothing else changes", async () => {
    await edit.click();
    const dialog = page.getByRole("dialog", { name: "Edit edit-me" });
    await expect(dialog.getByRole("button", { name: "Save" })).toBeDisabled();
    await dialog.getByRole("textbox", { name: "Name" }).fill("edited");
    await expect(dialog.getByRole("status")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("heading", { level: 1, name: "edited", exact: true })).toBeVisible();
    await expect(page.getByText("edited is saved.", { exact: true }).filter({ visible: true })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("edited");
    await expect(banner).toBeVisible();
  });

  await test.step("a new address warns first; saved, the server is New and asks for its host key", async () => {
    // The same machine by its address: the host key the scan finds is the test server's.
    const address = execFileSync("getent", ["hosts", "testserver"]).toString().split(/\s+/)[0];
    expect(address).toMatch(/^[\d.]+$|:/);
    await edit.click();
    const dialog = page.getByRole("dialog", { name: "Edit edited" });
    await dialog.getByRole("textbox", { name: "Host" }).fill(address);
    await expect(dialog.getByRole("status")).toContainText(NEW_CONNECTION);
    await expect(dialog.getByRole("status")).toContainText(NEW_ADDRESS);
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();

    await expect(header).toContainText("New");
    await expect(header).toContainText(`ubuntu@${address}:22`);
    await expect(banner).toBeHidden();
    await expect(
      page.getByText(/edited is saved\. Check the connection below to confirm its new host key/).filter({ visible: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Check connection" }).click();
    await expect(page.getByRole("textbox", { name: "Host key fingerprint" })).toHaveValue(testServerFingerprint());
    await expect(page.getByRole("button", { name: "Trust and bootstrap" })).toBeVisible();
  });
});
