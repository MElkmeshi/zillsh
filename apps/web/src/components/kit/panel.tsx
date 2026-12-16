import { useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * A panel, Cloudflare's layered card: a Line-bordered box on Rail whose 44px header
 * has its title, an optional count beside it and an action or link at its right end,
 * then a Paper card, flush with the box, with its content. The
 * Overview's charts and lists, an instance's facts, a server's latest run.
 * Loading and empty states show inside it; `busy` marks it while it loads.
 * Panels sit side by side in a grid that spans the content width. A list in a
 * panel runs to its edges: a `panelRows` list of `panelRow` items, 44px each.
 */
export function Panel({
  title,
  count,
  action,
  busy = false,
  className,
  children,
}: {
  title: string;
  count?: number;
  action?: ReactNode;
  busy?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      aria-busy={busy || undefined}
      data-panel
      className={cn("flex min-w-0 flex-col rounded-lg border bg-rail", className)}
    >
      <div className="flex min-h-11 flex-wrap items-center gap-2 px-4 py-1.5">
        <h2 id={headingId} className="font-medium text-muted-foreground">
          {title}
        </h2>
        {count !== undefined && <span className="text-xs text-muted-foreground tabular-nums">{count}</span>}
        {action && <div className="ml-auto flex items-center gap-2">{action}</div>}
      </div>
      <div data-panel-body className="-m-px flex grow flex-col gap-3 rounded-lg border bg-card p-4">
        {children}
      </div>
    </section>
  );
}

/** A list in a panel, to its edges: put it last in the panel. */
export const panelRows = "-mx-4 -mb-4 flex flex-col border-t first:-mt-4 first:border-t-0";
/** A row of a `panelRows` list: 44px, a Line under it but the last. */
export const panelRow = "flex min-h-11 items-center gap-3 border-b px-4 py-1.5 last:border-b-0";
