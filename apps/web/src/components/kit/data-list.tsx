import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { ActionsMenu, type MenuItem } from "./actions-menu";
import { ClickableRow } from "./clickable-row";
import { EmptyState, LIST_ERROR } from "./empty-state";
import { Pager } from "./pager";
import { listCard } from "./surface";

export type Column<T> = { header: string; cell(row: T): ReactNode; align?: "end" };

/** A list's header cells and rows, for every list built as a table. */
export const listHead = "h-10 border-b px-3 first:pl-4 last:pr-4 font-medium whitespace-nowrap";
export const listCell = "h-11 border-b px-3 first:pl-4 last:pr-4 py-1.5 whitespace-nowrap";

/**
 * A list as a table in a card: a 40px header on Rail, then 44px rows with a Line
 * between them, then its pager when it is paginated. No cell wraps: each stays on
 * one line, so every row stays 44px. With `rowHref`, the first cell
 * links to the row's record and a click anywhere on the row opens it; with
 * `rowMenu`, the row's own actions sit in a "⋯" at its end, shown on hover and on
 * keyboard focus. Empty, loading and error states are a centered block inside the
 * list. A wide list scrolls sideways inside itself, never the page.
 *
 * A page has one primary list, the default, under its ListToolbar. A record's
 * tab may add secondary lists (pending invites on Members), each under a
 * ListHeading with its count instead of a toolbar.
 *
 * Works in server and client components alike. From a server component, menu
 * items can only be links (`href`): a list whose rows have buttons belongs in a
 * client component.
 */
export function DataList<T>({
  kind = "primary",
  columns,
  rows,
  rowKey,
  rowLabel,
  rowHref,
  rowMenu,
  empty,
  icon,
  state,
  pager,
}: {
  kind?: "primary" | "secondary";
  columns: Column<T>[];
  rows: T[];
  /** A stable key per row; the index by default. */
  rowKey?(row: T): string;
  /** Names the row's "⋯" button: "Actions for <label>". */
  rowLabel?(row: T): string;
  /** The row's record; a row without one (undefined) opens nothing. */
  rowHref?(row: T): string | undefined;
  rowMenu?(row: T): MenuItem[];
  empty: ReactNode;
  /** Above the empty state's words. */
  icon?: LucideIcon;
  state?: "loading" | "error";
  /** A paginated list: its full count, and rows a page (25). */
  pager?: { total: number; pageSize?: number };
}) {
  return (
    <div data-list={kind} className={listCard}>
      {state === "loading" ? (
        <EmptyState state="loading">Loading…</EmptyState>
      ) : state === "error" ? (
        <EmptyState state="error">{LIST_ERROR}</EmptyState>
      ) : rows.length === 0 ? (
        <EmptyState icon={icon}>{empty}</EmptyState>
      ) : (
        // relative: the sr-only header is positioned inside the scrolling area, not past the page.
        <div className="relative overflow-x-auto">
        <table className="w-full border-collapse tabular-nums">
          <thead>
            <tr className="bg-rail text-left text-xs text-muted-foreground">
              {columns.map((column) => (
                <th
                  key={column.header}
                  scope="col"
                  className={cn(listHead, column.align === "end" && "text-right")}
                >
                  {column.header}
                </th>
              ))}
              {rowMenu && (
                <th scope="col" className={cn("w-12", listHead)}>
                  <span className="sr-only">Actions</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const href = rowHref?.(row);
              const cells = (
                <>
                  {columns.map((column, columnIndex) => (
                    <td
                      key={column.header}
                      className={cn(listCell, column.align === "end" && "text-right")}
                    >
                      {columnIndex === 0 && href ? (
                        <Link href={href} className="font-medium text-foreground hover:underline">
                          {column.cell(row)}
                        </Link>
                      ) : (
                        column.cell(row)
                      )}
                    </td>
                  ))}
                  {rowMenu && (
                    <td className={cn("text-right", listCell)}>
                      <RowMenu
                        label={rowLabel ? `Actions for ${rowLabel(row)}` : `Actions for row ${index + 1}`}
                        items={rowMenu(row)}
                      />
                    </td>
                  )}
                </>
              );
              const key = rowKey?.(row) ?? String(index);
              const className = "transition-colors last:[&>td]:border-b-0 hover:bg-hover";
              return href ? (
                <ClickableRow key={key} href={href} className={className} data-row>
                  {cells}
                </ClickableRow>
              ) : (
                <tr key={key} className={className} data-row>
                  {cells}
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      )}
      {pager && <Pager {...pager} className="border-t px-4" />}
    </div>
  );
}

/**
 * A row's "⋯" (in a `data-row`), shown on hover and on keyboard focus where a
 * pointer can hover, and always on touch screens (globals.css).
 */
export function RowMenu({ label, items }: { label: string; items: MenuItem[] }) {
  return (
    <span data-row-menu className="inline-flex">
      <ActionsMenu appearance="ghost" label={label} items={items} />
    </span>
  );
}
