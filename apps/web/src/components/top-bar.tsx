"use client";

import { Search } from "lucide-react";
import { Suspense, type ReactNode } from "react";
import { SidebarMenuButton, useSidebar } from "@/components/kit/shell";
import { Skeleton } from "@/components/ui/skeleton";
import { useHydrated } from "@/hooks/use-hydrated";

/**
 * The top bar, beside the sidebar and above the page: 58px, as Cloudflare's, sticky,
 * Paper with a Line under it and no shadow. It is as tall as the sidebar's team
 * switcher row, so their Lines run as one across the window.
 *
 * - At its start, below 1024px only, the menu button that opens the sidebar as a sheet.
 * - In the middle of the content area, the search field, which opens the command
 *   menu (⌘K): 36px, the kit's control height, up to 480px wide; below 768px a 28px
 *   search icon button.
 * - At its end, inset like the page (24px, 16px below 768px), on one 28px line:
 *   Live, the bell and the profile avatar with the user menu. Outside a team only
 *   the avatar shows, as Live and the bell belong to a team.
 *
 * The page's banner landmark. The slots may be server components that read the
 * request: each waits behind its own Suspense boundary.
 */
export function TopBar({
  live,
  notifications,
  userMenu,
}: {
  live?: ReactNode;
  notifications: ReactNode;
  userMenu: ReactNode;
}) {
  const shell = useSidebar();
  return (
    // Three columns, the sides equal, so the search sits in the middle of the content
    // area. From 768px each side keeps at least 120px, the width of Live, the bell and
    // the avatar, so the search narrows before it moves off center.
    <header
      aria-label="Top bar"
      data-top-bar
      className="sticky top-0 z-20 grid h-14.5 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-3 border-b bg-background px-(--inset) md:grid-cols-[minmax(7.5rem,1fr)_minmax(0,30rem)_minmax(7.5rem,1fr)]"
    >
      <div className="flex min-w-0 items-center">
        <SidebarMenuButton />
      </div>
      <SearchField onClick={shell?.openSearch} />
      {/* Never narrower than its content: the search gives way first. */}
      <div data-top-bar-end className="flex items-center justify-end gap-2">
        {live}
        <Suspense fallback={<div className="size-7" />}>{notifications}</Suspense>
        <Suspense fallback={<Skeleton className="size-7 rounded-full" />}>{userMenu}</Suspense>
      </div>
    </header>
  );
}

/** Opens the command menu: a 36px field reading "Search or jump to…" with its ⌘K hint; below 768px, its 28px icon alone. */
function SearchField({ onClick }: { onClick?: () => void }) {
  const hydrated = useHydrated();
  return (
    <button
      type="button"
      onClick={onClick}
      // Disabled until hydrated, so an early click is not silently lost.
      disabled={!hydrated}
      aria-haspopup="dialog"
      aria-keyshortcuts="Meta+K"
      title="Search or jump to… (⌘K)"
      className="flex h-7 min-w-0 items-center gap-2 rounded-md border text-left text-xs text-faint transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:w-7 max-md:justify-center max-md:border-transparent max-md:text-muted-foreground max-md:hover:bg-hover max-md:hover:text-foreground md:h-9 md:w-full md:rounded-lg md:bg-rail md:px-3 md:text-sm md:hover:border-input"
    >
      <Search aria-hidden className="size-4 shrink-0 md:text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate max-md:sr-only">Search or jump to…</span>
      <kbd aria-hidden className="rounded-sm border bg-background px-1 font-sans text-[11px] leading-4 font-medium text-muted-foreground max-md:hidden">
        ⌘K
      </kbd>
    </button>
  );
}
