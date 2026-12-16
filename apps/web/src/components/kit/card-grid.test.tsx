import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { CardGrid } from "./card-grid";

vi.mock("next/navigation", () => ({
  usePathname: () => "/teams/t1/instances",
  useSearchParams: () => new URLSearchParams(),
}));

afterEach(cleanup);

const rows = [
  { id: "a", name: "shop" },
  { id: "b", name: "staging" },
  { id: "c", name: "demo" },
];

test("a card per row in a named list, two to a row from lg, as the page's primary list", () => {
  render(
    <CardGrid
      label="Instances"
      rows={rows}
      rowKey={(row) => row.id}
      card={(row) => <article aria-label={row.name}>{row.name}</article>}
      empty="No instances yet."
    />,
  );
  const list = screen.getByRole("list", { name: "Instances" });
  expect(list.getAttribute("data-list")).toBe("primary");
  expect(list.hasAttribute("data-card-grid")).toBe(true);
  expect(list.className).toContain("lg:grid-cols-2");
  expect(list.className).not.toMatch(/max-w/);
  const cards = screen.getAllByRole("listitem");
  expect(cards.map((card) => card.textContent)).toEqual(["shop", "staging", "demo"]);
  expect(cards.every((card) => card.hasAttribute("data-card"))).toBe(true);
});

test("a grid's empty, loading and error states are a centered block in a card, like a list's", () => {
  const props = { label: "Instances", rowKey: (row: (typeof rows)[number]) => row.id, card: () => null };
  const { rerender } = render(<CardGrid {...props} rows={[]} empty="No instances yet." />);
  const state = () => document.querySelector("[data-card-grid]")!;
  expect(state().textContent).toBe("No instances yet.");
  expect([...state().classList]).toEqual(expect.arrayContaining(["rounded-lg", "border", "bg-card", "shadow-xs"]));
  expect(state().getAttribute("data-list")).toBe("primary");

  // A secondary grid (the Overview's) shows its states the same way.
  rerender(<CardGrid {...props} rows={[]} empty="No instances yet." kind="secondary" />);
  expect(state().getAttribute("data-list")).toBe("secondary");
  expect([...state().classList]).toEqual(expect.arrayContaining(["rounded-lg", "border", "bg-card", "shadow-xs"]));

  rerender(<CardGrid {...props} rows={[]} empty="No instances yet." state="loading" />);
  expect(screen.getByRole("status").textContent).toBe("Loading…");
  rerender(<CardGrid {...props} rows={rows} empty="No instances yet." state="error" />);
  expect(screen.getByRole("alert").textContent).toContain("could not be loaded");
  expect(screen.queryByRole("listitem")).toBeNull();
});

test("a paginated grid has its pager below the grid, and in its card when it is empty", () => {
  const props = {
    label: "Instances",
    rowKey: (row: (typeof rows)[number]) => row.id,
    card: (row: (typeof rows)[number]) => <article aria-label={row.name}>{row.name}</article>,
  };
  const { rerender } = render(<CardGrid {...props} rows={rows} empty="No instances yet." pager={{ total: 3 }} />);
  const grid = screen.getByRole("list", { name: "Instances" });
  const pager = document.querySelector("[data-pager]")!;
  expect(grid.contains(pager)).toBe(false);
  expect(grid.nextElementSibling).toBe(pager);
  expect(pager.textContent).toContain("1–3 of 3");

  rerender(<CardGrid {...props} rows={[]} empty="No instances yet." pager={{ total: 0 }} />);
  expect(document.querySelector("[data-card-grid]")!.lastElementChild!.hasAttribute("data-pager")).toBe(true);
});
