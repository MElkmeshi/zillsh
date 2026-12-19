"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * A table row that opens `href` when clicked anywhere, except on its own
 * controls and on what they open (a menu or dialog, which React bubbles here
 * from their portals). The row's first cell also holds a real link, for the
 * keyboard and for opening in a new tab.
 *
 * With `onOpen` instead of `href`, the row opens something in place (a dialog),
 * and its first cell holds a button (`data-row-open`) that does the same. A click
 * on the row focuses that button first, so the dialog gives focus back to it.
 */
export function ClickableRow({
  href,
  onOpen,
  className,
  children,
  ...rest
}: { href?: string; onOpen?(): void; className?: string; children: ReactNode } & Record<`data-${string}`, unknown>) {
  const router = useRouter();
  return (
    <tr
      {...rest}
      className={cn("cursor-pointer", className)}
      onClick={(event) => {
        const target = event.target as Element;
        if (!event.currentTarget.contains(target)) return; // from a portal: a menu or dialog
        if (target.closest("a, button, input, select, textarea, label")) return;
        if (window.getSelection()?.toString()) return; // selecting text is not a click
        if (onOpen) {
          event.currentTarget.querySelector<HTMLElement>("[data-row-open]")?.focus({ preventScroll: true });
          onOpen();
        } else if (href) router.push(href);
      }}
    >
      {children}
    </tr>
  );
}
