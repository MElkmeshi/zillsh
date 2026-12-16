import { expect, test } from "@playwright/test";
import { newMember, skipSetup } from "./helpers";
import { teamPathOf, teamUrl } from "./test-user";

// Runs in "chromium". A new team takes two steps: its name with its domain and
// certificates, then its setup, invite links and destinations, both optional.

test("a fresh account creates its first team with a domain and Let's Encrypt, then an invite link and a destination", async ({
  page,
  browser,
}) => {
  test.setTimeout(3 * 60_000); // five pages, each compiled on its first visit

  // A fresh account, in no team: it joins a team of the owner's, which the owner then deletes.
  const door = await page.request.post("/api/teams", { data: { name: "Threshold" } });
  expect(door.status()).toBe(201);
  const doorId = ((await door.json()) as { id: string }).id;
  await page.goto("/");
  const fresh = await newMember(page, browser, doorId, { name: "Fay Fresh", email: "fay@example.com" }, "developer");
  expect((await page.request.delete(`/api/teams/${doorId}`)).status()).toBe(204);
  const freshPage = await fresh.newPage();

  await test.step("step 1: the name, a base domain and Let's Encrypt with its email", async () => {
    await freshPage.goto("/");
    await expect(freshPage.getByRole("heading", { level: 1, name: "Create your first team" })).toBeVisible();
    // Type once the form is hydrated: the sidebar's switcher is enabled once it is.
    await expect(freshPage.getByRole("button", { name: "Choose a team" })).toBeEnabled();
    await freshPage.getByRole("textbox", { name: "Team name" }).fill("Acme");
    await freshPage.getByRole("textbox", { name: "Base domain" }).fill("odoo.acme.test");
    await expect(freshPage.getByRole("textbox", { name: "Let's Encrypt email" })).toHaveCount(0);
    await freshPage.getByRole("combobox", { name: "Certificates" }).selectOption("letsencrypt");
    await freshPage.getByRole("textbox", { name: "Let's Encrypt email" }).fill("ops@acme.test");
    await freshPage.getByRole("button", { name: "Create team" }).click();
  });

  await test.step("step 2: an invite link and a destination, then Go to Acme", async () => {
    await expect(freshPage.getByRole("heading", { level: 1, name: "Set up Acme" })).toBeVisible();
    await expect(freshPage).toHaveURL(/\/teams\/[0-9a-f-]{36}\/setup$/);
    await freshPage.getByRole("button", { name: "Create invite link" }).click();
    await expect(freshPage.getByText("Invite link for a developer")).toBeVisible();
    await expect(freshPage.getByRole("textbox", { name: "Invite link" })).toHaveValue(/\/invite\/[\w-]{43}$/);

    await freshPage.getByRole("button", { name: "Add destination" }).click();
    const dialog = freshPage.getByRole("dialog", { name: "Add destination" });
    await dialog.getByRole("textbox", { name: "Name" }).fill("#acme-alerts");
    await dialog.getByRole("textbox", { name: "URL" }).fill("https://hooks.slack.com/services/T000/B000/x9Qa");
    await dialog.getByRole("button", { name: "Add destination" }).click();
    await expect(dialog).toBeHidden();
    const added = freshPage.getByRole("list", { name: "Destinations added" }).getByRole("listitem");
    await expect(added).toHaveCount(1);
    await expect(added).toContainText("#acme-alerts");
    await expect(added).toContainText("8 events");

    await freshPage.getByRole("button", { name: "Go to Acme" }).click();
    await expect(freshPage).toHaveURL(teamUrl);
    await expect(freshPage.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
    await expect(freshPage.getByRole("button", { name: "Team Acme" })).toBeVisible();
  });

  const acme = teamPathOf(freshPage.url());
  await test.step("Settings has it all: the domain, the invite and the destination", async () => {
    await freshPage.goto(`${acme}/settings/general`);
    await expect(freshPage.getByRole("textbox", { name: "Base domain" })).toHaveValue("odoo.acme.test");
    await expect(freshPage.getByRole("combobox", { name: "Certificates" })).toHaveValue("letsencrypt");
    await expect(freshPage.getByRole("textbox", { name: "Let's Encrypt email" })).toHaveValue("ops@acme.test");

    await freshPage.goto(`${acme}/settings/members`);
    await expect(freshPage.getByRole("button", { name: /^Actions for the developer invite/ })).toHaveCount(1);

    await freshPage.goto(`${acme}/settings/notifications`);
    const row = freshPage.getByRole("row").filter({ hasText: "#acme-alerts" });
    await expect(row).toContainText("Slack");
    await expect(row).toContainText("8 events");
  });
  await fresh.close();
});

test("New team's setup can be left with Skip for now", async ({ page }) => {
  await page.goto("/teams/new");
  await expect(page.getByRole("heading", { level: 1, name: "New team" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Choose a team" })).toBeEnabled();
  await page.getByRole("textbox", { name: "Team name" }).fill("Sprout");
  await page.getByRole("button", { name: "Create team" }).click();

  await expect(page.getByRole("region", { name: "Invite people" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Notifications" })).toBeVisible();
  await skipSetup(page, "Sprout");
  // An empty team's Overview, which says where to start; nothing was set up.
  await expect(page.getByRole("region", { name: "Get started" })).toBeVisible();
  const team = teamPathOf(page.url());
  const invites = (await (await page.request.get(`/api${team}/invites`)).json()) as unknown[];
  const destinations = (await (await page.request.get(`/api${team}/destinations`)).json()) as unknown[];
  expect([invites, destinations]).toEqual([[], []]);
});
