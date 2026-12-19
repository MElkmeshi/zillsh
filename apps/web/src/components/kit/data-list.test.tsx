import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Server as ServerIcon } from "lucide-react";
import { afterEach, expect, test, vi } from "vitest";
import { DataList } from "./data-list";
import { ListHeading } from "./list-heading";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

type Server = { id: string; name: string; host: string };
const rows: Server[] = [
  { id: "s1", name: "web-1", host: "203.0.113.10" },
  { id: "s2", name: "web-2", host: "203.0.113.11" },
];
const columns = [
  { header: "Name", cell: (row: Server) => row.name },
  { header: "Host", cell: (row: Server) => row.host, align: "end" as const },
];

test("DataList links each row to its record and puts its actions in a ⋯ at the end", async () => {
  const remove = vi.fn();
  render(
    <DataList
      columns={columns}
      rows={rows}
      rowKey={(row) => row.id}
      rowLabel={(row) => row.name}
      rowHref={(row) => `/servers/${row.id}`}
      rowMenu={(row) => [{ label: `Delete ${row.name}…`, destructive: true, onClick: remove }]}
      empty="No servers yet."
    />,
  );

  expect(screen.getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual(["Name", "Host", "Actions"]);
  expect(screen.getByRole("link", { name: "web-1" }).getAttribute("href")).toBe("/servers/s1");

  // Clicking anywhere on the row opens it.
  fireEvent.click(screen.getByRole("cell", { name: "203.0.113.11" }));
  expect(push).toHaveBeenCalledWith("/servers/s2");

  // Its menu does not.
  push.mockClear();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Actions for web-1" })));
  await act(async () => fireEvent.click(screen.getByRole("menuitem", { name: "Delete web-1…" })));
  expect(remove).toHaveBeenCalledOnce();
  expect(push).not.toHaveBeenCalled();
});

test("a row that opens in place: its first cell is a button, a click on the row opens it and focuses that button; a row without one is plain", async () => {
  const open = vi.fn();
  const remove = vi.fn();
  render(
    <DataList
      columns={columns}
      rows={rows}
      rowKey={(row) => row.id}
      rowLabel={(row) => row.name}
      rowOpen={(row) => (row.id === "s1" ? { label: `Log of ${row.name}`, onOpen: () => open(row.id) } : undefined)}
      rowMenu={(row) => [{ label: `Delete ${row.name}…`, destructive: true, onClick: remove }]}
      empty="No servers yet."
    />,
  );

  const button = screen.getByRole("button", { name: "Log of web-1" });
  expect(button.textContent).toBe("web-1");
  fireEvent.click(button);
  expect(open).toHaveBeenCalledExactlyOnceWith("s1");

  // Anywhere on the row: the button takes focus first, for the dialog to give it back.
  open.mockClear();
  fireEvent.click(screen.getByRole("cell", { name: "203.0.113.10" }));
  expect(open).toHaveBeenCalledExactlyOnceWith("s1");
  expect(document.activeElement).toBe(button);

  // Not its "⋯", and not a row with nothing to open.
  open.mockClear();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Actions for web-1" })));
  await act(async () => fireEvent.click(screen.getByRole("menuitem", { name: "Delete web-1…" })));
  expect(remove).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("cell", { name: "203.0.113.11" }));
  expect(open).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: /^Log of web-2/ })).toBeNull();
  expect(screen.getByRole("row", { name: /web-2/ }).className).not.toContain("cursor-pointer");
  expect(push).not.toHaveBeenCalled();
});

test("DataList shows empty, loading and error states in its own area", () => {
  const { rerender } = render(<DataList columns={columns} rows={[]} empty="No servers yet." />);
  // Inside the list's own card, the page's primary list unless it says otherwise.
  expect(screen.getByText("No servers yet.").closest('[data-list="primary"]')).not.toBeNull();
  expect(screen.queryByRole("table")).toBeNull();

  rerender(<DataList columns={columns} rows={rows} empty="No servers yet." state="loading" />);
  expect(screen.getByRole("status").textContent).toBe("Loading…");

  rerender(<DataList columns={columns} rows={rows} empty="No servers yet." state="error" />);
  expect(screen.getByRole("alert").textContent).toMatch(/could not be loaded/);

  // Without rowHref or rowMenu, rows are plain and there is no actions column.
  rerender(<DataList columns={columns} rows={rows} empty="No servers yet." />);
  expect(screen.queryByRole("link")).toBeNull();
  expect(screen.getAllByRole("columnheader")).toHaveLength(2);
});

test("a secondary list sits under a heading with its count, marked secondary", () => {
  render(
    <>
      <ListHeading title="Invites" count={rows.length} description="Each link works once." />
      <DataList kind="secondary" columns={columns} rows={rows} empty="No pending invites." />
    </>,
  );
  const heading = screen.getByRole("heading", { name: "Invites" });
  expect(heading.parentElement?.textContent).toBe("Invites2");
  expect(screen.getByRole("table").closest('[data-list="secondary"]')).not.toBeNull();
  expect(screen.queryByRole("link", { name: /View all/ })).toBeNull();
});

test("ListHeading links to the full list with View all, at the right of its count", () => {
  render(<ListHeading title="Servers" count={31} more={{ href: "/teams/t1/servers", name: "View every server" }} />);
  const link = screen.getByRole("link", { name: "View every server" });
  expect(link.getAttribute("href")).toBe("/teams/t1/servers");
  expect(link.textContent).toBe("View all");
  expect(link.previousElementSibling?.textContent).toBe("31");
});

test("DataList is a card: a 40px header on Rail, 44px rows whose cells never wrap, scrolling sideways inside itself", () => {
  const { rerender } = render(
    <DataList
      columns={columns}
      rows={rows}
      rowLabel={(row) => row.name}
      rowMenu={() => [{ label: "Edit", onClick: () => {} }]}
      empty="No servers yet."
    />,
  );
  // Paper, a Line around it, 8px corners and a soft shadow; its corners clip the header and rows.
  const list = document.querySelector("[data-list]")!;
  expect([...list.classList]).toEqual(
    expect.arrayContaining(["rounded-lg", "border", "bg-card", "shadow-xs", "overflow-hidden"]),
  );
  // A wide list scrolls sideways inside the card, not the page.
  expect(screen.getByRole("table").parentElement!.className).toContain("overflow-x-auto");
  expect(screen.getAllByRole("row")[0].className).toEqual(expect.stringContaining("bg-rail text-left text-xs text-muted-foreground"));
  // Cells pad 12px at their sides, 16px at the card's edges.
  const padded = ["px-3", "first:pl-4", "last:pr-4"];
  const headers = screen.getAllByRole("columnheader");
  for (const header of headers) {
    expect(header.className.split(" ")).toEqual(expect.arrayContaining(["h-10", "font-medium", ...padded]));
  }
  // 44px rows with a Line between them and Hover on hover, whose cells never wrap.
  for (const row of screen.getAllByRole("row").slice(1)) expect(row.className).toContain("hover:bg-hover");
  for (const cell of screen.getAllByRole("cell")) {
    expect(cell.className.split(" ")).toEqual(
      expect.arrayContaining(["h-11", "border-b", "whitespace-nowrap", ...padded]),
    );
  }
  // A row's own "⋯" hides until the row is hovered or focused (globals.css), on rows marked for it.
  const menu = screen.getByRole("button", { name: "Actions for web-1" });
  expect(menu.closest("[data-row-menu]")).not.toBeNull();
  expect(menu.closest("[data-row]")).not.toBeNull();

  // Empty: a centered block inside the card, 48px above and below, with its icon in Ink 3 when it has one.
  rerender(<DataList columns={columns} rows={[]} empty="No servers yet." icon={ServerIcon} />);
  const empty = screen.getByText("No servers yet.").closest("[data-empty-state]")!;
  expect(empty.parentElement).toBe(document.querySelector("[data-list]"));
  expect(empty.className).toEqual(expect.stringContaining("justify-center"));
  expect(empty.className).toEqual(expect.stringContaining("py-12"));
  expect(empty.className).toEqual(expect.stringContaining("text-center"));
  const icon = empty.querySelector("svg")!;
  expect(icon.getAttribute("aria-hidden")).toBe("true");
  expect(icon.getAttribute("class")).toEqual(expect.stringContaining("size-8 text-faint"));
  // Its words follow the icon.
  expect(icon.nextElementSibling!.textContent).toBe("No servers yet.");

  // Without an icon, the words alone.
  rerender(<DataList columns={columns} rows={[]} empty="No servers yet." />);
  expect(document.querySelector("[data-empty-state] svg")).toBeNull();
});
