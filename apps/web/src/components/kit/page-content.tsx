import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * A stack of cards (panels, a list with its toolbar, form sections), 16px between
 * them, as the page templates lay out their own children. For a part of a page that
 * renders several.
 */
export function PageContent({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flex min-w-0 flex-col gap-4", className)}>{children}</div>;
}
