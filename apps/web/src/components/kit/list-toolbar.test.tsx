import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, test } from "vitest";
import { ListToolbar } from "./list-toolbar";

afterEach(cleanup);

function Toolbar() {
  const [value, setValue] = useState("");
  return (
    <>
      <input aria-label="Elsewhere" />
      <ListToolbar
        search={{ placeholder: "Search servers", value, onChange: setValue }}
        filters={<button type="button">Status: All</button>}
        count="3 servers"
      />
    </>
  );
}

test('ListToolbar focuses search on "/" but not while typing in an input', () => {
  render(<Toolbar />);
  const search = screen.getByRole("searchbox", { name: "Search servers" });
  expect(document.activeElement).not.toBe(search);

  // From the page itself, "/" moves to the search and is not typed into it.
  fireEvent.keyDown(document.body, { key: "/" });
  expect(document.activeElement).toBe(search);
  expect((search as HTMLInputElement).value).toBe("");

  // While typing in another field, "/" is just a character.
  const elsewhere = screen.getByRole("textbox", { name: "Elsewhere" });
  elsewhere.focus();
  const event = fireEvent.keyDown(elsewhere, { key: "/" });
  expect(event).toBe(true); // not prevented
  expect(document.activeElement).toBe(elsewhere);
});

test("ListToolbar puts the search first, then filters, then the count", () => {
  render(<Toolbar />);
  const toolbar = document.querySelector("[data-list-toolbar]")!;
  const focusable = toolbar.querySelectorAll("input, button");
  expect(focusable[0]).toBe(screen.getByRole("searchbox", { name: "Search servers" }));
  expect(toolbar.textContent).toMatch(/Status: All.*3 servers$/);

  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "web" } });
  expect(screen.getByRole("searchbox")).toHaveProperty("value", "web");
});

test("ListToolbar is a row on the ground, not a band, with a 36px search", () => {
  render(<Toolbar />);
  const toolbar = document.querySelector("[data-list-toolbar]")!;
  expect(toolbar.className.split(" ").filter((name) => /^(-mx-|border|bg-|px-)/.test(name))).toEqual([]);
  const search = screen.getByRole("searchbox", { name: "Search servers" });
  expect(search.className.split(" ")).toContain("h-9");
  expect(search.className.split(" ")).not.toContain("h-7");
});

test("ListToolbar's search has a clear button once it has text, which empties it and keeps the focus there", () => {
  render(<Toolbar />);
  const search = screen.getByRole("searchbox", { name: "Search servers" });
  expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();
  fireEvent.change(search, { target: { value: "web" } });
  fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
  expect(search).toHaveProperty("value", "");
  expect(document.activeElement).toBe(search);
  expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();
});

test("ListToolbar's own controls take the right end, in place of a count", () => {
  render(
    <ListToolbar
      search={{ placeholder: "Search the log", value: "", onChange: () => {} }}
      end={<button type="button">Resume</button>}
    />,
  );
  const end = screen.getByRole("button", { name: "Resume" }).parentElement!;
  expect(end.className).toContain("ml-auto");
});
