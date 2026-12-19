"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

/**
 * A log in a monospace panel (Mono 12 on Rail) that follows new lines, unless the
 * reader scrolled up. With `fill`, it takes the rest of the content's height, in
 * a column of flex parents, and scrolls inside. With `start`, an index into the
 * log (a failed run's failure, lib/run-failure.ts), it opens with that line at
 * its top instead, once for each `start`, and follows new lines again once the
 * reader is at the end.
 */
export function LogPanel({
  log,
  label,
  empty = "Waiting for output…",
  fill = false,
  start,
  className,
}: {
  log: string;
  label: string;
  /** Shown while there is no log. */
  empty?: string;
  fill?: boolean;
  start?: number;
  className?: string;
}) {
  const panel = useRef<HTMLPreElement>(null);
  const mark = useRef<HTMLSpanElement>(null);
  const follow = useRef(true);
  const shownStart = useRef<number | undefined>(undefined);
  const marked = start !== undefined && start >= 0 && start < log.length;

  useEffect(() => {
    const pre = panel.current;
    if (!pre) return;
    if (mark.current && shownStart.current !== start) {
      shownStart.current = start;
      // offsetTop, inside the panel (relative), is untouched by a dialog's opening zoom.
      pre.scrollTop = mark.current.offsetTop - (Number.parseFloat(getComputedStyle(pre).paddingTop) || 0);
      follow.current = pre.scrollHeight - pre.scrollTop - pre.clientHeight < 24;
    } else if (follow.current) pre.scrollTop = pre.scrollHeight;
  }, [log, start]);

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
        "relative overflow-auto rounded-lg border p-4 font-mono text-mono whitespace-pre-wrap",
        // Filling a page, it is a card on the ground; else it sits in a card.
        fill ? "min-h-80 flex-1 basis-0 bg-card shadow-xs" : "max-h-96 bg-rail",
        className,
      )}
    >
      {marked ? (
        <>
          {log.slice(0, start)}
          <span ref={mark} data-log-start>
            {log.slice(start)}
          </span>
        </>
      ) : (
        log || empty
      )}
    </pre>
  );
}
