import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { FormSection } from "./form-section";

afterEach(cleanup);

const classes = (element: Element) => [...element.classList];

test("FormSection is a titled region with its description", () => {
  render(
    <FormSection title="Domain and certificates" description="Where instances answer.">
      <input aria-label="Base domain" />
    </FormSection>,
  );
  const section = screen.getByRole("region", { name: "Domain and certificates" });
  expect(section.textContent).toContain("Where instances answer.");
  expect(screen.getByRole("textbox", { name: "Base domain" })).toBeDefined();
});

test("FormSection: a card; from lg, the title on the left third and the fields across the right two, without a box of their own", () => {
  render(
    <FormSection title="Team" description="Its name.">
      <input aria-label="Team name" />
    </FormSection>,
  );
  const section = screen.getByRole("region", { name: "Team" });
  const grid = section.firstElementChild!;
  const [heading, panel] = [...grid.children];

  // Three columns from lg (in a section at least 768px wide); one column, stacked, below it.
  expect(classes(grid)).toContain("grid");
  expect(classes(grid)).toContain("lg:@3xl:grid-cols-3");
  expect(classes(grid).filter((name) => /^grid-cols-/.test(name))).toEqual([]);
  expect(classes(section)).toContain("@container");

  // The title and description first, then the panel across two columns, with the fields in it.
  expect(heading.matches("[data-form-section-heading]")).toBe(true);
  expect(heading.querySelector("h2")?.textContent).toBe("Team");
  expect(heading.textContent).toContain("Its name.");
  expect(panel.matches("[data-form-panel]")).toBe(true);
  expect(classes(panel)).toContain("lg:@3xl:col-span-2");
  expect(classes(panel).filter((name) => /^(rounded|border|bg-|shadow|p-|px-|py-)/.test(name))).toEqual([]);
  // A card: Paper, a Line around it, 8px corners, a soft shadow and 24px padding, inside the page's inset.
  expect(classes(section)).toEqual(expect.arrayContaining(["rounded-lg", "border", "bg-card", "shadow-xs", "p-6"]));
  expect(classes(section).filter((name) => name.includes("-mx-"))).toEqual([]);
  // Sections are cards apart from each other, without a rule between them.
  expect(classes(section).filter((name) => name.includes("border-t"))).toEqual([]);
  expect(classes(heading.querySelector("h2")!)).toContain("text-emphasis");
  expect(panel.contains(screen.getByRole("textbox", { name: "Team name" }))).toBe(true);

  // Nothing narrows it: it is as wide as the page.
  expect([section, ...section.querySelectorAll("*")].flatMap(classes).filter((name) => name.includes("max-w"))).toEqual(
    [],
  );
});

test("FormSection wide: the title above, and the panel across the full width, for a side-by-side diff", () => {
  render(
    <FormSection title="Odoo configuration" description="Review your change." wide>
      <p>The diff</p>
    </FormSection>,
  );
  const section = screen.getByRole("region", { name: "Odoo configuration" });
  expect(section.hasAttribute("data-form-section-wide")).toBe(true);
  const grid = section.firstElementChild!;
  const [heading, panel] = [...grid.children];
  expect(classes(grid).filter((name) => name.includes("grid-cols"))).toEqual([]);
  expect(heading.matches("[data-form-section-heading]")).toBe(true);
  expect(panel.matches("[data-form-panel]")).toBe(true);
  expect(classes(panel).filter((name) => name.includes("col-span"))).toEqual([]);
  expect(panel.textContent).toBe("The diff");
});
