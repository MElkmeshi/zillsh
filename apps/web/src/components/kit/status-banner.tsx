import type { ReactNode } from "react";
import { StatusGlyph } from "./status-pill";

/**
 * A record's state that limits what can be done on it (a stopped instance): a
 * band at the top of its page, under its header and tabs, edge to edge on the
 * neutral surface, as FailureBanner is on the critical one. The status's glyph,
 * what the state is, one line on what it means, then at its right end the
 * action that ends it (Start), for those who may.
 */
export function StatusBanner({
  status,
  title,
  description,
  action,
}: {
  /** The status word, for its glyph: "Stopped". */
  status: string;
  /** "shop is stopped". */
  title: string;
  description: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      data-status-banner
      className="-mx-(--inset) flex min-h-11 items-center gap-3 border-b bg-status-neutral-surface px-(--inset) py-2"
    >
      <span aria-hidden className="flex">
        <StatusGlyph status={status} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <p className="font-medium text-status-neutral-text">{title}</p>
        <p className="text-muted-foreground">{description}</p>
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </section>
  );
}
