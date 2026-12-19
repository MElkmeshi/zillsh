"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

/**
 * A tab and its URL; `also`, other URLs whose pages belong to it (an update's page,
 * under …/updates/, is the History tab's).
 */
export type RecordTab = { label: string; href: string; also?: string[] };

/**
 * A record's tabs, at the foot of its page header: the overview first, Settings last.
 * Cloudflare's segmented control: a 36px track, the current tab a Paper segment in it.
 * Each is a link to its own URL, so a tab can be
 * linked to and reloaded; the current one has aria-current="page". A page under a
 * tab's URL, or under one of its `also`, belongs to that tab. Too many for a narrow
 * window, they scroll inside themselves.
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

/** The tab with the longest URL (its own or one of `also`) equal to, or a parent of, the current path. */
function currentTab(tabs: RecordTab[], pathname: string) {
  const under = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  return tabs
    .flatMap((tab) => [tab.href, ...(tab.also ?? [])].filter(under).map((href) => ({ tab: tab.href, length: href.length })))
    .sort((a, b) => b.length - a.length)[0]?.tab;
}
