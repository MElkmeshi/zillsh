import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { Stat, StatStrip } from "./stat-strip";

afterEach(cleanup);

test("the strip is one region of stats in one card, the stats separated by Lines, none a card of its own", () => {
  render(
    <StatStrip label="At a glance">
      <Stat label="Instances" value={3} />
      <Stat label="Servers" value={2} />
    </StatStrip>,
  );
  const strip = screen.getByRole("region", { name: "At a glance" });
  expect(strip.querySelectorAll("[data-stat]")).toHaveLength(2);
  // One card, which clips the outer Lines of its stats.
  expect([...strip.classList]).toEqual(
    expect.arrayContaining(["rounded-lg", "border", "bg-card", "shadow-xs", "overflow-hidden"]),
  );
  // Five to a row from lg.
  expect(strip.className).toContain("lg:grid-cols-5");
  for (const stat of strip.querySelectorAll("[data-stat]")) {
    expect(stat.className).not.toMatch(/rounded|shadow|bg-card/);
    // A Line on its left and top: between stats only, once the card clips the outer ones.
    expect(stat.className.split(" ")).toEqual(expect.arrayContaining(["border-t", "border-l", "-mt-px", "-ml-px"]));
  }
});

test("a stat: its label, its value at Stat, then its note line; a link when it has one", () => {
  render(<Stat label="Instances" value={3} notes={[{ text: "of 4 running" }]} href="/teams/t1/instances" />);
  // The label first, for the eye and for screen readers alike.
  const stat = screen.getByRole("link", { name: "Instances 3 of 4 running" });
  expect(stat.getAttribute("href")).toBe("/teams/t1/instances");
  expect(stat.hasAttribute("data-stat")).toBe(true);
  const label = stat.querySelector("[data-stat-label]")!;
  const value = stat.querySelector("[data-stat-value]")!;
  expect(value.textContent).toBe("3");
  expect(value.className).toContain("text-stat");
  expect(value.className).toContain("tabular-nums");
  // Shown in the order they are read: nothing reorders them.
  expect([...stat.children]).toEqual([label, value, value.nextElementSibling]);
  expect(stat.innerHTML).not.toMatch(/\border-\d/);
  expect(value.nextElementSibling!.textContent).toBe("of 4 running");
  expect(stat.querySelector("[data-bad]")).toBeNull();
});

test("only the bad part of the note line is red or amber, never the whole stat; parts join with commas", () => {
  render(
    <Stat
      label="Backups"
      value={1}
      notes={[{ text: "of 3 production" }, { text: "2 overdue", bad: "warning" }, { text: "1 failed", bad: "critical" }]}
    />,
  );
  expect(screen.queryByRole("link")).toBeNull();
  const stat = document.querySelector("[data-stat]")!;
  expect(stat.textContent).toBe("Backups1of 3 production, 2 overdue, 1 failed");
  expect(stat.className).not.toMatch(/status-/);
  expect(screen.getByText("of 3 production").className).not.toMatch(/status-/);
  expect(screen.getByText("2 overdue").className).toContain("text-status-warning-text");
  expect(screen.getByText("1 failed").className).toContain("text-status-critical-text");
});

test("while it loads: its label and the shape of its numbers, busy, and no link yet", () => {
  render(<Stat label="Servers" loading href="/teams/t1/servers" />);
  expect(screen.queryByRole("link")).toBeNull();
  const stat = document.querySelector("[data-stat]")!;
  expect(stat.getAttribute("aria-busy")).toBe("true");
  expect(stat.textContent).toBe("Servers");
  expect(stat.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(2);
});
