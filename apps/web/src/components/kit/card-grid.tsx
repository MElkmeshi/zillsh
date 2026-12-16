import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { EmptyState, LIST_ERROR } from "./empty-state";
import { Pager } from "./pager";
import { listCard } from "./surface";

/**
 * A list as cards: the Instances list's card view, and the Overview's production
 * instances. Two cards to a row from `lg`, one below, across the content width;
 * each card is Paper with a Line border and 8px corners. Like a
 * DataList, it is the page's primary list by default, under its ListToolbar, and
 * its empty, loading and error states are the same centered block, in a card.
 * Each card is the component `card` renders, usually an <article>. Paginated, its
 * pager is below the grid.
 */
export function CardGrid<T>({
  label,
  rows,
  rowKey,
  card,
  empty,
  icon,
  state,
  kind = "primary",
  pager,
}: {
  /** Names the list, for example "Instances". */
  label: string;
  rows: T[];
  rowKey(row: T): string;
  card(row: T): ReactNode;
  empty: ReactNode;
  /** Above the empty state's words. */
  icon?: LucideIcon;
  state?: "loading" | "error";
  kind?: "primary" | "secondary";
  pager?: { total: number; pageSize?: number };
}) {
  if (state || rows.length === 0) {
    return (
      <div data-list={kind} data-card-grid className={listCard}>
        {state === "loading" ? (
          <EmptyState state="loading">Loading…</EmptyState>
        ) : state === "error" ? (
          <EmptyState state="error">{LIST_ERROR}</EmptyState>
        ) : (
          <EmptyState icon={icon}>{empty}</EmptyState>
        )}
        {pager && <Pager {...pager} className="border-t px-4" />}
      </div>
    );
  }
  return (
    <>
    <ul data-list={kind} data-card-grid aria-label={label} className="grid gap-4 lg:grid-cols-2">
      {rows.map((row) => (
        <li key={rowKey(row)} data-card className="flex min-w-0 flex-col [&>*]:grow">
          {card(row)}
        </li>
      ))}
    </ul>
    {pager && <Pager {...pager} />}
    </>
  );
}
