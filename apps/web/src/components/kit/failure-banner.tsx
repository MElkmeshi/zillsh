import type { ReactNode } from "react";
import { StatusGlyph } from "./status-pill";

/**
 * A record's last run failed (a server's bootstrap, an instance's update): a
 * banner at the top of its page, under its header and tabs, on the critical
 * surface. The failed glyph, what failed and at which step, then the
 * first line of the error in Mono; at its right end, the action that runs it
 * again (Retry), for those who may.
 */
export function FailureBanner({
  title,
  step,
  error,
  action,
}: {
  /** "The last update failed". */
  title: string;
  /** The step it stopped at, when known. */
  step?: string | null;
  /** The first line of the error. */
  error: string;
  action?: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      data-failure-banner
      className="flex min-h-15 items-center gap-3 rounded-lg border border-status-critical/25 bg-status-critical-surface px-4 py-3"
    >
      <span aria-hidden className="flex">
        <StatusGlyph status="Failed" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <p>
          <span className="font-medium text-status-critical-text">{title}</span>
          {step && (
            <>
              {" "}
              at <span className="font-medium">{step}</span>
            </>
          )}
        </p>
        <p className="line-clamp-2 font-mono text-mono break-words text-muted-foreground" title={error}>
          {error}
        </p>
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </section>
  );
}
