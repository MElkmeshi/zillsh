import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DataList } from "./data-list";
import { ListToolbar } from "./list-toolbar";
import { Pager, useListParam } from "./pager";

const route = vi.hoisted(() => ({
  pathname: "/teams/t1/servers",
  search: "",
  replace: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => route.pathname,
  useSearchParams: () => new URLSearchParams(route.search),
  useRouter: () => ({ replace: route.replace }),
}));

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

test('Pager shows "26–50 of 132" on page 2 and links to pages 1 and 3', () => {
  route.search = "q=web&page=2";
  render(<Pager total={132} />);

  // Where the list is at the left; Previous and Next, in words, at the right.
  const pager = document.querySelector("[data-pager]")!;
  expect(pager.textContent).toBe("26–50 of 132PreviousNext");
  expect(pager.className).toContain("justify-between");
  // Page 1 is the list without ?page=; the search stays.
  expect(screen.getByRole("link", { name: "Previous page" }).getAttribute("href")).toBe("/teams/t1/servers?q=web");
  expect(screen.getByRole("link", { name: "Next page" }).getAttribute("href")).toBe(
    "/teams/t1/servers?q=web&page=3",
  );
});

test("Pager disables both arrows when everything fits on one page", () => {
  route.search = "";
  render(<Pager total={7} />);

  expect(document.querySelector("[data-pager]")!.textContent).toContain("1–7 of 7");
  expect(screen.queryAllByRole("link")).toHaveLength(0);
  expect(screen.getByRole("button", { name: "Previous page" })).toHaveProperty("disabled", true);
  expect(screen.getByRole("button", { name: "Next page" })).toHaveProperty("disabled", true);
});

function Servers() {
  const [query, setQuery] = useListParam("q", 300);
  return (
    <>
      <ListToolbar search={{ placeholder: "Search servers", value: query, onChange: setQuery }} />
      <DataList
        columns={[{ header: "Name", cell: (row: { name: string }) => row.name }]}
        rows={[{ name: "web-1" }]}
        rowKey={(row) => row.name}
        empty="No servers yet."
        pager={{ total: 132 }}
      />
    </>
  );
}

test("changing the search resets the page to 1", () => {
  route.search = "page=3";
  render(<Servers />);
  // The pager is the foot of the list's card, not in the toolbar.
  const toolbar = document.querySelector("[data-list-toolbar]")!;
  expect(toolbar.querySelector("[data-pager]")).toBeNull();
  const list = document.querySelector("[data-list]")!;
  expect(list.lastElementChild!.hasAttribute("data-pager")).toBe(true);
  expect(list.lastElementChild!.textContent).toContain("51–75 of 132");

  const search = screen.getByRole("searchbox", { name: "Search servers" });
  fireEvent.change(search, { target: { value: "web" } });
  expect(search).toHaveProperty("value", "web"); // at once, before the URL changes
  expect(route.replace).not.toHaveBeenCalled();

  act(() => vi.advanceTimersByTime(300));
  expect(route.replace).toHaveBeenCalledTimes(1);
  expect(route.replace).toHaveBeenCalledWith("/teams/t1/servers?q=web", { scroll: false });
});
