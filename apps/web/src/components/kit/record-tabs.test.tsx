import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { RecordTabs } from "./record-tabs";

const pathname = vi.hoisted(() => ({ value: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => pathname.value }));

afterEach(cleanup);

const base = "/teams/t1/instances/k3x9m2pa";
const tabs = [
  { label: "Overview", href: base },
  { label: "Backups", href: `${base}/backups` },
  { label: "Settings", href: `${base}/settings` },
];

const current = () =>
  screen
    .getAllByRole("link")
    .filter((link) => link.getAttribute("aria-current") === "page")
    .map((link) => link.textContent);

test("RecordTabs marks the current tab with aria-current", () => {
  pathname.value = `${base}/backups`;
  const { rerender } = render(<RecordTabs tabs={tabs} />);
  expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(
    tabs.map((tab) => tab.href),
  );
  expect(current()).toEqual(["Backups"]);

  // The overview matches only itself, not every page under it.
  pathname.value = base;
  rerender(<RecordTabs tabs={tabs} />);
  expect(current()).toEqual(["Overview"]);

  // A page under a tab belongs to that tab.
  pathname.value = `${base}/backups/b7`;
  rerender(<RecordTabs tabs={tabs} />);
  expect(current()).toEqual(["Backups"]);

  // "settings" is not "settings-old".
  pathname.value = `${base}/settings-old`;
  rerender(<RecordTabs tabs={tabs} />);
  expect(current()).toEqual(["Overview"]);
});

test("a page under one of a tab's other URLs belongs to it: an update's page is History's", () => {
  const withHistory = [tabs[0], { label: "History", href: `${base}/history`, also: [`${base}/updates`] }, ...tabs.slice(1)];
  pathname.value = `${base}/updates/u1`;
  const { rerender } = render(<RecordTabs tabs={withHistory} />);
  // Its link stays the tab's own URL.
  expect(screen.getByRole("link", { name: "History" }).getAttribute("href")).toBe(`${base}/history`);
  expect(current()).toEqual(["History"]);

  pathname.value = `${base}/history`;
  rerender(<RecordTabs tabs={withHistory} />);
  expect(current()).toEqual(["History"]);

  pathname.value = `${base}/updates-old`;
  rerender(<RecordTabs tabs={withHistory} />);
  expect(current()).toEqual(["Overview"]);
});
