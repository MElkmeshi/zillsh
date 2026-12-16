"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

/**
 * A log in a monospace panel (Mono 12 on Rail) that follows new lines, unless the
 * reader scrolled up. With `fill`, it takes the rest of the content's height, in
 * a column of flex parents, and scrolls inside.
 */
export function LogPanel({
  log,
  label,
  empty = "Waiting for output…",
  fill = false,
}: {
  log: string;
  label: string;
  /** Shown while there is no log. */
  empty?: string;
  fill?: boolean;
}) {
  const panel = useRef<HTMLPreElement>(null);
  const follow = useRef(true);

  useEffect(() => {
    if (panel.current && follow.current) panel.current.scrollTop = panel.current.scrollHeight;
  }, [log]);

  return (
    <pre
      ref={panel}
      tabIndex={0}
      aria-label={label}
      onScroll={(event) => {
        const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
        follow.current = scrollHeight - scrollTop - clientHeight < 24;
      }}
      className={cn(
        "overflow-auto rounded-lg border p-4 font-mono text-mono whitespace-pre-wrap",
        // Filling a page, it is a card on the ground; else it sits in a card.
        fill ? "min-h-80 flex-1 basis-0 bg-card shadow-xs" : "max-h-96 bg-rail",
      )}
    >
      {log || empty}
    </pre>
  );
}
