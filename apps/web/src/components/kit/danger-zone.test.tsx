import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { DangerZone } from "./danger-zone";
import { FormSection } from "./form-section";

afterEach(cleanup);

const classes = (element: Element) => [...element.classList];

test("DangerZone lists each destructive action with what it does", () => {
  render(
    <DangerZone
      items={[
        {
          title: "Delete team",
          description: "Deletes the team with its memberships and invites.",
          action: <button type="button">Delete team…</button>,
        },
      ]}
    />,
  );
  const zone = document.querySelector("[data-danger-zone]")!;
  expect(screen.getByRole("region", { name: "Danger zone" })).toBe(zone);
  expect(zone.textContent).toContain("Deletes the team with its memberships and invites.");
  expect(screen.getByRole("button", { name: "Delete team…" })).toBeDefined();
});

test("DangerZone is the last card, red-bordered, laid out like the other sections", () => {
  render(
    <>
      <FormSection title="Team">
        <input aria-label="Team name" />
      </FormSection>
      <DangerZone
        items={[{ title: "Delete team", description: "Deletes it.", action: <button type="button">Delete team…</button> }]}
      />
    </>,
  );
  const section = screen.getByRole("region", { name: "Team" });
  const zone = screen.getByRole("region", { name: "Danger zone" });

  // A card like every section, 24px padding, its border red.
  expect(classes(zone)).toEqual(expect.arrayContaining(["rounded-lg", "border", "bg-card", "shadow-xs", "p-6"]));
  expect(classes(zone)).toContain("border-destructive/40");
  expect(classes(section)).not.toContain("border-destructive/40");

  // The same columns as a FormSection: the title on the left, the actions across the right two thirds.
  const grid = zone.firstElementChild!;
  expect(classes(grid)).toEqual(classes(section.firstElementChild!));
  const [heading, panel] = [...grid.children];
  expect(heading.querySelector("h2")?.textContent).toBe("Danger zone");
  expect(classes(heading.querySelector("h2")!)).toContain("text-destructive");
  expect(panel.matches("[data-form-panel]")).toBe(true);
  expect(classes(panel)).toContain("lg:@3xl:col-span-2");
  // The card is its one box: none inside it.
  expect(classes(panel).filter((name) => /border|rounded/.test(name))).toEqual([]);
  expect(panel.contains(screen.getByRole("button", { name: "Delete team…" }))).toBe(true);
});
