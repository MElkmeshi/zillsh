import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { Panel } from "./panel";

afterEach(cleanup);

test("a titled card: its count beside the title, its action at the right, its content below", () => {
  render(
    <Panel title="Needs attention" count={3} action={<a href="/all">View all</a>}>
      <p>Rows</p>
    </Panel>,
  );
  const panel = screen.getByRole("region", { name: "Needs attention" });
  expect(panel.hasAttribute("data-panel")).toBe(true);
  expect(panel.hasAttribute("aria-busy")).toBe(false);
  expect(within(panel).getByRole("heading", { level: 2 }).textContent).toBe("Needs attention");
  expect(panel.textContent).toBe("Needs attention3View allRows");
  expect(within(panel).getByRole("link", { name: "View all" }).parentElement!.className).toContain("ml-auto");
});

test("busy while its content loads, and no count until it has one", () => {
  render(
    <Panel title="Recent activity" busy>
      <p>Loading</p>
    </Panel>,
  );
  const panel = screen.getByRole("region", { name: "Recent activity" });
  expect(panel.getAttribute("aria-busy")).toBe("true");
  expect(panel.textContent).toBe("Recent activityLoading");
});

test("a layered card: a 44px header in Ink 2 on Rail, then the content in a Paper card with 16px padding", () => {
  render(
    <Panel title="Facts" action={<a href="/all">View all</a>}>
      <p>Rows</p>
    </Panel>,
  );
  const panel = screen.getByRole("region", { name: "Facts" });
  expect([...panel.classList]).toEqual(expect.arrayContaining(["rounded-lg", "border", "bg-rail"]));
  const [head, body] = [...panel.children];
  expect(head.className).toContain("min-h-11");
  expect(head.contains(within(panel).getByRole("link", { name: "View all" }))).toBe(true);
  expect(within(head as HTMLElement).getByRole("heading", { level: 2 }).className).toEqual(
    expect.stringContaining("font-medium text-muted-foreground"),
  );
  expect(body.hasAttribute("data-panel-body")).toBe(true);
  expect([...body.classList]).toEqual(expect.arrayContaining(["rounded-lg", "border", "bg-card", "p-4"]));
  expect(body.textContent).toBe("Rows");
});
