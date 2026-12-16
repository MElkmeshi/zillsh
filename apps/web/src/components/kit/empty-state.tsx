import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { listCard } from "./surface";

/**
 * A list's or a page's state in place of its content: a centered block with an icon,
 * if it has one, its words and its action, if any. Lists show their empty, loading
 * and error states in one, inside their card; a page without its content (not found,
 * not allowed) shows its reason in one.
 */
export function EmptyState({
  icon: Icon,
  children,
  state,
  className,
}: {
  icon?: LucideIcon;
  children: ReactNode;
  /** "loading" is announced as a status, "error" as an alert. */
  state?: "loading" | "error";
  className?: string;
}) {
  return (
    <div
      data-empty-state
      role={state === "loading" ? "status" : state === "error" ? "alert" : undefined}
      className={cn(
        "flex flex-col items-center justify-center gap-3 px-6 py-12 text-center text-muted-foreground",
        state === "error" && "text-destructive",
        className,
      )}
    >
      {Icon && <Icon aria-hidden strokeWidth={1.5} className="size-8 text-faint" />}
      <div>{children}</div>
    </div>
  );
}

/** What a list shows while it cannot be loaded. */
export const LIST_ERROR = "This list could not be loaded. Reload the page to try again.";

/** A page's reason for showing nothing else, under its header (not found, not allowed): a centered block in a card. */
export function PageMessage({ children }: { children: ReactNode }) {
  return (
    <div data-page-message className={listCard}>
      <EmptyState>{children}</EmptyState>
    </div>
  );
}
