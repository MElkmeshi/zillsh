"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export type RecordTab = { label: string; href: string };

/**
 * A record's tabs, at the foot of its page header: the overview first, Settings last.
 * Cloudflare's segmented control: a 36px track, the current tab a Paper segment in it.
 * Each is a link to its own URL, so a tab can be
 * linked to and reloaded; the current one has aria-current="page". A page under a
 * tab's URL belongs to that tab. Too many for a narrow window, they scroll inside
 * themselves.
 */
export function RecordTabs({ tabs, className }: { tabs: RecordTab[]; className?: string }) {
  const pathname = usePathname();
  const current = currentTab(tabs, pathname);
  return (
    <nav aria-label="Sections" className={cn("overflow-x-auto [scrollbar-width:none]", className)}>
      <ul className="flex h-9 w-max rounded-lg border bg-hover p-0.5">
        {tabs.map((tab) => {
          const active = tab.href === current;
          return (
            <li key={tab.href} className="shrink-0">
              <Link
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-full items-center rounded-md px-3 font-medium text-muted-foreground hover:text-foreground focus-visible:outline-offset-[-2px]",
                  active && "bg-card text-foreground shadow-xs ring-1 ring-border",
                )}
              >
                {tab.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** The tab whose URL is the longest one equal to, or a parent of, the current path. */
function currentTab(tabs: RecordTab[], pathname: string) {
  return tabs
    .filter((tab) => pathname === tab.href || pathname.startsWith(`${tab.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
}
