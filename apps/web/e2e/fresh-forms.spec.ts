import { expect, test, type Page } from "@playwright/test";
import { addServer } from "./helpers";
import { teamPathOf, teamUrl } from "./test-user";

// Runs in "chromium", in a team of its own, "Tidy", so the counts it reads are its own.
// Next.js keeps the last pages visited, with what was typed in them (Cache Components
// keeps them in React's Activity). An add form must still start empty whenever someone
// comes to it. New instance's case is in e2e/production.spec.ts, which removes an instance.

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

/** The sidebar's Servers, whose text ends with the team's count of servers. */
const serversSection = (page: Page) =>
  page.locator("#sidebar").getByRole("navigation", { name: "Main" }).getByRole("link", { name: /^Servers/ });

test("after a server is deleted, Add server starts empty, and the list and the sidebar's count follow", async ({
  page,
}) => {
  test.setTimeout(2 * 60_000); // four pages, each compiled on its first visit
  await newTeam(page, "Tidy");
  const team = teamPathOf(page.url());

  await test.step("add a server through the form, which then shows its next steps", async () => {
    await addServer(page, "draft-1", team);
    await expect(page.getByRole("button", { name: "Check connection" })).toBeVisible();
  });

  await test.step("leave for its page, through the list, and delete it", async () => {
    await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Servers" }).click();
    await expect(page.getByRole("heading", { name: "Servers" })).toBeVisible();
    await expect(serversSection(page)).toHaveText(/1$/);
    await page.getByRole("link", { name: "draft-1" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "draft-1" })).toBeVisible();
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Delete server…" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete server", exact: true }).click();
  });

  await test.step("the list and the sidebar's count are fresh, without a reload", async () => {
    await expect(page).toHaveURL(/\/servers$/);
    await expect(page.getByText("No servers yet.").filter({ visible: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "draft-1" })).toHaveCount(0);
    await expect(serversSection(page)).toHaveText(/0$/);
  });

  await test.step("Add server starts empty", async () => {
    await page.getByRole("link", { name: "Add server" }).click();
    await expect(page.getByRole("heading", { name: "Add server" })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Name", exact: true })).toHaveValue("");
    await expect(page.getByRole("textbox", { name: "Host" })).toHaveValue("");
    await expect(page.getByRole("spinbutton", { name: "SSH port" })).toHaveValue("22");
    await expect(page.getByRole("textbox", { name: "SSH user" })).toHaveValue("");
    await expect(page.getByRole("textbox", { name: "Zillsh's public key" })).toHaveCount(0);
  });
});

test("New team starts empty each time someone comes to it, and Back brings the draft back", async ({ page }) => {
  await page.goto("/teams/new");
  await expect(page.getByRole("button", { name: "Choose a team" })).toBeEnabled();
  await page.getByRole("textbox", { name: "Team name" }).fill("Half typed");

  // Leave through a link, then come back through another: a fresh form.
  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Teams" }).click();
  await expect(page.getByRole("heading", { name: "Teams" })).toBeVisible();
  await page.getByRole("link", { name: "New team" }).click();
  await expect(page.getByRole("textbox", { name: "Team name" })).toHaveValue("");

  // The browser's Back and Forward keep what was typed, as they do for any page.
  await page.getByRole("textbox", { name: "Team name" }).fill("Typed again");
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Teams" })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole("textbox", { name: "Team name" })).toHaveValue("Typed again");
});
