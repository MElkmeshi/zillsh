import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Globe, Layers } from "lucide-react";
import { afterEach, expect, test, vi } from "vitest";
import { CommandsProvider, useCurrentPageActions } from "./commands";
import { PageHeader } from "./page-header";
import { StatusPill } from "./status-pill";

vi.mock("next/navigation", () => ({ usePathname: () => "/teams/t1/instances/k3x9m2pa/logs" }));

afterEach(cleanup);

const header = () => document.querySelector("[data-page-header]") as HTMLElement;

test("a list page: its one h1 at Title, its description, no breadcrumb; it scrolls away", () => {
  render(<PageHeader breadcrumb={[{ label: "Instances" }]} description="The Odoo instances on this team's servers." />);
  // Only the top bar sticks.
  expect(header().className).not.toContain("sticky");

  const headings = screen.getAllByRole("heading");
  expect(headings).toHaveLength(1);
  const title = screen.getByRole("heading", { level: 1, name: "Instances" });
  // 30px, and 24px below 768px.
  expect(title.className).toContain("text-title");
  expect(title.className).toContain("max-md:text-2xl");

  // A page without a parent has no breadcrumb: its title says where it is.
  expect(screen.queryByRole("navigation", { name: "Breadcrumb" })).toBeNull();
  const description = screen.getByText("The Odoo instances on this team's servers.");
  expect(description.tagName).toBe("P");
  expect(description.className).toContain("text-muted-foreground");

  expect(header().querySelector("[data-page-actions]")).toBeNull();
  expect(screen.queryByLabelText("Properties")).toBeNull();
  expect(screen.queryByRole("navigation", { name: "Sections" })).toBeNull();
});

test("with a parent, the breadcrumb in Ink 2: earlier crumbs are links split by a quiet slash, the last is this page", () => {
  render(<PageHeader breadcrumb={[{ label: "Servers", href: "/teams/t1/servers" }, { label: "web-1" }]} />);
  const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
  expect(crumbs.textContent).toBe("Servers/web-1");
  expect(crumbs.querySelector("ol")!.className).toContain("text-muted-foreground");
  const servers = within(crumbs).getByRole("link", { name: "Servers" });
  expect(servers.getAttribute("href")).toBe("/teams/t1/servers");
  // The slash is decoration.
  expect(within(crumbs).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Servers", "web-1"]);
  expect(within(crumbs).getByText("web-1").getAttribute("aria-current")).toBe("page");
  // The crumb is not a heading; the title under it is the page's one h1.
  expect(within(crumbs).queryByRole("heading")).toBeNull();
  expect(screen.getAllByRole("heading").map((heading) => heading.textContent)).toEqual(["web-1"]);
});

test("a title that says more than the last crumb", () => {
  render(<PageHeader breadcrumb={[{ label: "Teams", href: "/teams" }, { label: "Setup" }]} title="Set up Ops" />);
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Set up Ops");
  expect(within(screen.getByRole("navigation", { name: "Breadcrumb" })).getByText("Setup")).toBeDefined();
});

test("a record: its name with its pills, its properties in place of a description, then its tabs", () => {
  render(
    <PageHeader
      breadcrumb={[{ label: "Instances", href: "/teams/t1/instances" }, { label: "shop" }]}
      pills={<StatusPill status="Running" />}
      properties={[
        { icon: Globe, label: "Address", value: <a href="https://shop.example.com">shop.example.com</a> },
        { icon: Layers, label: "Version", value: "Odoo 17.0" },
      ]}
      tabs={[
        { label: "Overview", href: "/teams/t1/instances/k3x9m2pa" },
        { label: "Logs", href: "/teams/t1/instances/k3x9m2pa/logs" },
      ]}
    />,
  );
  const title = screen.getByRole("heading", { level: 1, name: "shop" });
  // The pills on the title's line.
  expect(title.parentElement!.textContent).toBe("shopRunning");

  // Properties: an icon and a value each, named for screen readers and on hover, in Ink 2.
  const properties = screen.getByLabelText("Properties");
  expect(properties.className).toContain("text-muted-foreground");
  const terms = within(properties).getAllByRole("term").map((term) => term.textContent);
  const values = within(properties).getAllByRole("definition").map((value) => value.textContent);
  expect(terms).toEqual(["Address", "Version"]);
  expect(values).toEqual(["shop.example.com", "Odoo 17.0"]);
  expect([...properties.children].map((item) => item.getAttribute("title"))).toEqual(["Address", "Version"]);
  expect(properties.textContent).not.toContain("·");

  // The tabs close the header.
  const tabs = within(header()).getByRole("navigation", { name: "Sections" });
  expect(header().lastElementChild).toBe(tabs);
  expect(within(tabs).getByRole("link", { name: "Logs" }).getAttribute("aria-current")).toBe("page");
});

test("the actions on the title's line: the secondary ones, the one primary, then ⋯, its destructive items last", async () => {
  const restart = vi.fn();
  render(
    <PageHeader
      breadcrumb={[{ label: "Instances" }]}
      actions={{
        primary: { label: "New instance", href: "/teams/t1/instances/new" },
        secondary: [{ label: "Import", onClick: vi.fn() }],
        menu: [
          { label: "Remove all…", destructive: true, onClick: vi.fn() },
          { label: "Restart", onClick: restart },
        ],
      }}
    />,
  );
  const actions = header().querySelector("[data-page-actions]") as HTMLElement;
  // On the same line as the title.
  expect(actions.parentElement).toBe(screen.getByRole("heading", { level: 1 }).parentElement!.parentElement);
  expect([...actions.children].map((node) => node.getAttribute("aria-label") ?? node.textContent)).toEqual([
    "Import",
    "New instance",
    "More actions",
  ]);
  const primary = actions.querySelector("[data-primary-action]")!;
  expect(primary.textContent).toBe("New instance");
  expect(primary.getAttribute("href")).toBe("/teams/t1/instances/new");
  expect(actions.querySelectorAll("[data-primary-action]")).toHaveLength(1);
  // 36px controls, no arrows on them.
  expect(within(actions).getByRole("button", { name: "Import" }).className).toContain("h-9");
  expect(within(actions).getByRole("button", { name: "More actions" }).className).toContain("size-9");
  expect(actions.textContent).not.toContain("→");

  // Destructive items go last in the menu.
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "More actions" })));
  expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Restart", "Remove all…"]);
  await act(async () => fireEvent.click(screen.getByRole("menuitem", { name: "Restart" })));
  expect(restart).toHaveBeenCalledOnce();
});

test("an action to another site opens in a new tab, with an arrow out", () => {
  render(<PageHeader breadcrumb={[{ label: "shop" }]} actions={{ primary: { label: "Open Odoo", href: "https://shop.example.com" } }} />);
  const link = screen.getByRole("link", { name: "Open Odoo" });
  expect(link.getAttribute("target")).toBe("_blank");
  expect(link.getAttribute("rel")).toBe("noreferrer");
  expect(link.querySelector("svg")).not.toBeNull();
});

test("a disabled action says why: it stays focusable, the reason is its description and shows on focus; only while disabled", async () => {
  render(
    <PageHeader
      breadcrumb={[{ label: "shop" }]}
      actions={{
        secondary: [
          { label: "Update now", onClick: () => {}, disabled: true, reason: "Start the instance first" },
          { label: "Back up", onClick: () => {}, reason: "Not shown" },
        ],
      }}
    />,
  );
  const update = screen.getByRole("button", { name: "Update now" });
  // Focusable, so a keyboard reaches it; disabled for everyone, screen readers included.
  expect(update).toHaveProperty("disabled", false);
  expect(update.getAttribute("aria-disabled")).toBe("true");
  expect(update.tabIndex).toBe(0);
  expect(update.className).toContain("aria-disabled:opacity-50");
  const description = document.getElementById(update.getAttribute("aria-describedby")!)!;
  expect(description.textContent).toBe("Start the instance first");
  expect(description.hidden).toBe(true);
  // Its tooltip shows on focus (and hover) with the reason.
  await act(async () => {
    update.focus();
    fireEvent.focus(update);
  });
  await vi.waitFor(() => expect(document.querySelector('[data-slot="tooltip-content"]')?.textContent).toBe("Start the instance first"));

  const backUp = screen.getByRole("button", { name: "Back up" });
  expect(backUp).toHaveProperty("disabled", false);
  expect(backUp.getAttribute("aria-disabled")).toBeNull();
  expect(backUp.getAttribute("aria-describedby")).toBeNull();
});

test("on a phone, a secondary action marked menuOnPhone is the first item of ⋯; the command menu offers it once", async () => {
  const phone = { matches: true, addEventListener() {}, removeEventListener() {} };
  vi.stubGlobal("matchMedia", (query: string) => ({ ...phone, matches: query.includes("max-width") }));
  function Offered() {
    return <output aria-label="Offered">{useCurrentPageActions().map((action) => action.label).join(", ")}</output>;
  }
  const logIn = vi.fn();
  render(
    <CommandsProvider>
      <PageHeader
        breadcrumb={[{ label: "shop" }]}
        actions={{
          secondary: [
            { label: "Update now", onClick: () => {} },
            { label: "Log in as…", onClick: logIn, menuOnPhone: true },
          ],
          primary: { label: "Open Odoo", href: "https://shop.example.com" },
          menu: [{ label: "Restart", onClick: () => {} }],
        }}
      />
      <Offered />
    </CommandsProvider>,
  );
  const actions = header().querySelector("[data-page-actions]") as HTMLElement;
  expect([...actions.children].map((node) => node.getAttribute("aria-label") ?? node.textContent)).toEqual([
    "Update now",
    "Open Odoo",
    "More actions",
  ]);
  expect(screen.getByRole("status", { name: "Offered" }).textContent).toBe("Update now, Log in as…, Open Odoo, Restart");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "More actions" })));
  expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Log in as…", "Restart"]);
  await act(async () => fireEvent.click(screen.getByRole("menuitem", { name: "Log in as…" })));
  expect(logIn).toHaveBeenCalledOnce();
  vi.unstubAllGlobals();
  cleanup();

  // Wider, it is a button beside the others.
  vi.stubGlobal("matchMedia", () => ({ ...phone, matches: false }));
  render(
    <PageHeader
      breadcrumb={[{ label: "shop" }]}
      actions={{ secondary: [{ label: "Log in as…", onClick: logIn, menuOnPhone: true }], menu: [{ label: "Restart", onClick: () => {} }] }}
    />,
  );
  expect(screen.getByRole("button", { name: "Log in as…" })).toBeDefined();
  vi.unstubAllGlobals();
});

test("its actions are the page's actions in the command menu, in the header's order, destructive last", () => {
  function Offered() {
    return <output aria-label="Offered">{useCurrentPageActions().map((action) => action.label).join(", ")}</output>;
  }
  render(
    <CommandsProvider>
      <PageHeader
        breadcrumb={[{ label: "Instances" }]}
        actions={{
          secondary: [{ label: "Update now", onClick: () => {} }],
          primary: { label: "New instance", href: "/teams/t1/instances/new", shortcut: "C" },
          menu: [
            { label: "Remove…", destructive: true, onClick: () => {} },
            { label: "Restart", onClick: () => {} },
          ],
        }}
      />
      <Offered />
    </CommandsProvider>,
  );
  expect(screen.getByRole("status", { name: "Offered" }).textContent).toBe("Update now, New instance, Restart, Remove…");
  // Its shortcut, for assistive technology; the key itself is the shortcuts' (kit/shortcuts.tsx).
  expect(screen.getByRole("link", { name: "New instance" }).getAttribute("aria-keyshortcuts")).toBe("C");
});
