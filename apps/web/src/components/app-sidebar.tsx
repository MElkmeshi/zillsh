"use client";

import {
  Activity,
  Boxes,
  Info,
  LayoutDashboard,
  PanelLeftClose,
  PanelLeftOpen,
  Server,
  Settings,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { Suspense, useCallback, useEffect, useId, useRef, useState, type ReactElement, type ReactNode, type Ref } from "react";
import { CommandsProvider } from "@/components/kit/commands";
import { ShellContent, SidebarProvider, useSidebar } from "@/components/kit/shell";
import { StatusGlyph } from "@/components/kit/status-pill";
import { useLiveEvents } from "@/components/live/use-live-events";
import { TopBar } from "@/components/top-bar";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { api } from "@/lib/api/client";
import { totalOf } from "@/lib/paging";
import { cn } from "@/lib/utils";

/**
 * The shell of every page with a session: the sidebar on the left, full height,
 * and beside it the content area: the top bar (top-bar.tsx), then the page
 * (`children`, the <main>). The slots may be server components that read the
 * request: each waits behind its own Suspense boundary, so the rest of the shell
 * shows at once. `teamSwitcher` goes in the sidebar; `live`, `notifications` and
 * `userMenu` in the top bar. `commandMenu` is ⌘K's menu and the shortcuts
 * (command-menu.tsx); pages offer it their actions (kit/commands.tsx).
 */
export function AppShell({
  teamSwitcher,
  live,
  notifications,
  userMenu,
  commandMenu,
  children,
}: {
  teamSwitcher: ReactNode;
  live?: ReactNode;
  notifications: ReactNode;
  userMenu: ReactNode;
  commandMenu?: ReactNode;
  children: ReactNode;
}) {
  const sidebar = useRef<HTMLElement>(null);
  return (
    <SidebarProvider sidebar={sidebar}>
      <CommandsProvider>
        <div className="flex min-h-svh">
          <AppSidebar ref={sidebar} teamSwitcher={teamSwitcher} />
          <ShellContent>
            <TopBar live={live} notifications={notifications} userMenu={userMenu} />
            {children}
          </ShellContent>
        </div>
        <Suspense>{commandMenu}</Suspense>
      </CommandsProvider>
    </SidebarProvider>
  );
}

/**
 * The sidebar, 256px on Paper with a Line at its edge, sticky and full height: the
 * team switcher in a 58px row, as tall as the top bar beside it, with a Line under
 * it that continues the top bar's; then the team's sections in groups, and at the foot
 * the collapse button. From 1024px it collapses to 56px of icons (`[`
 * or that button); below, it is hidden and opens as a sheet from the top bar's
 * menu button. Outside a team it has only About.
 *
 * An <aside> named "Sidebar": the top bar is the page's banner.
 */
function AppSidebar({ ref, teamSwitcher }: { ref: Ref<HTMLElement>; teamSwitcher: ReactNode }) {
  const shell = useSidebar();
  const open = shell?.sheetOpen ?? false;
  return (
    <TooltipProvider>
      {open && (
        <div aria-hidden className="fixed inset-0 z-30 bg-black/20 lg:hidden dark:bg-black/50" onClick={shell?.closeSheet} />
      )}
      <aside
        ref={ref}
        id="sidebar"
        aria-label="Sidebar"
        data-sheet={open ? "open" : undefined}
        className={cn(
          "z-40 flex w-64 shrink-0 flex-col border-r bg-background",
          // Below 1024px: a sheet over the page, hidden until the menu button opens it.
          "max-lg:fixed max-lg:inset-y-0 max-lg:left-0 max-lg:invisible max-lg:-translate-x-full max-lg:transition-[translate,visibility] max-lg:duration-200 motion-reduce:transition-none",
          "max-lg:data-[sheet=open]:visible max-lg:data-[sheet=open]:translate-x-0 max-lg:data-[sheet=open]:shadow-popover",
          // Opening, it is visible at once, so it can take focus: a transition of
          // visibility would keep it hidden for its first frame. Closing, it stays
          // visible while it slides out.
          "max-lg:motion-safe:data-[sheet=open]:transition-[translate]",
          // From 1024px: beside the page, sticky, 56px of icons when collapsed.
          "lg:sticky lg:top-0 lg:h-svh lg:collapsed:w-14",
        )}
      >
        {/* Its Line spans the sidebar, so it meets the top bar's. */}
        <div
          data-sidebar-top
          className="flex h-14.5 shrink-0 items-center border-b px-3 lg:collapsed:px-2"
        >
          <Suspense fallback={<Skeleton className="h-8 w-full" />}>{teamSwitcher}</Suspense>
        </div>
        {/* The sections read the URL, which is known only at request time. */}
        <Suspense fallback={<nav aria-label="Main" className="flex-1" />}>
          <Sections />
        </Suspense>
        <div className="flex h-12 shrink-0 items-center border-t px-3 max-lg:hidden lg:collapsed:px-2">
          <CollapseButton />
        </div>
      </aside>
    </TooltipProvider>
  );
}

/**
 * The sidebar's own control, in a 48px row at its foot: collapse to icons, or
 * expand. From 1024px. Its icon lines up with the sections' icons.
 */
function CollapseButton() {
  const shell = useSidebar();
  if (!shell) return null;
  const label = shell.collapsed ? "Expand sidebar" : "Collapse sidebar";
  const Icon = shell.collapsed ? PanelLeftOpen : PanelLeftClose;
  return (
    <SidebarTip label={label} always>
      <button
        type="button"
        onClick={shell.toggleCollapsed}
        aria-label={label}
        aria-keyshortcuts="["
        className="flex h-8.5 shrink-0 items-center justify-center rounded-lg px-3 text-muted-foreground transition-colors outline-none hover:bg-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring lg:collapsed:w-full lg:collapsed:px-0"
      >
        <Icon aria-hidden className="size-4" />
      </button>
    </SidebarTip>
  );
}

/**
 * A tooltip for an item of the collapsed sidebar, whose words are hidden.
 * `always`: also while it is expanded, for a control with no words of its own.
 */
function SidebarTip({ label, always = false, children }: { label: string; always?: boolean; children: ReactElement }) {
  const shell = useSidebar();
  const collapsed = shell?.collapsed ?? false;
  return (
    <Tooltip disabled={!always && !collapsed}>
      <TooltipTrigger render={children} />
      <TooltipContent side="right" className={cn(!always && "max-lg:hidden")}>
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

/** The scrolling part between the team switcher and the foot. */
const navClass = "flex min-h-0 flex-1 flex-col gap-px overflow-y-auto p-3 lg:collapsed:px-2";

type Section = { label: string; icon: LucideIcon; href: string; current: boolean; trailing?: ReactNode };

/** The current team's sections in their groups, from the URL, with their counts; only About outside a team. */
function Sections() {
  const { teamId } = useParams<{ teamId?: string }>();
  const pathname = usePathname();
  const counts = useCounts(teamId, pathname);
  // In a team, About stays in it: its system info counts the team's servers and instances.
  const about = (href: string) => <Item label="About" icon={Info} href={href} current={pathname === href} />;
  if (!teamId) {
    return (
      <nav aria-label="Main" className={navClass}>
        {about("/about")}
      </nav>
    );
  }

  const base = `/teams/${teamId}`;
  const servers =
    counts && (counts.failed > 0 ? "Failed" : counts.unreachable > 0 ? "Unreachable" : undefined);
  const resources: Section[] = [
    {
      label: "Instances",
      icon: Boxes,
      href: `${base}/instances`,
      current: inSection(pathname, `${base}/instances`),
      trailing: counts && <Count value={counts.instances} />,
    },
    {
      label: "Servers",
      icon: Server,
      href: `${base}/servers`,
      current: inSection(pathname, `${base}/servers`),
      trailing: counts && (
        <>
          {servers && <StatusGlyph status={servers} />}
          <Count value={counts.servers} />
        </>
      ),
    },
  ];
  const team: Section[] = [
    { label: "Activity", icon: Activity, href: `${base}/activity`, current: inSection(pathname, `${base}/activity`) },
    // The team record: its first tab, and every tab under /settings.
    {
      label: "Settings",
      icon: Settings,
      href: `${base}/settings/general`,
      current: inSection(pathname, `${base}/settings`),
    },
  ];

  return (
    <nav aria-label="Main" className={navClass}>
      {/* The team's own page: current there only, not under its other sections. */}
      <Item label="Overview" icon={LayoutDashboard} href={base} current={pathname === base} />
      <Group label="Resources">
        {resources.map((section) => (
          <Item key={section.label} {...section} />
        ))}
      </Group>
      <Group label="Team">
        {team.map((section) => (
          <Item key={section.label} {...section} />
        ))}
        {about(`${base}/about`)}
      </Group>
    </nav>
  );
}

/** Sections under a label; collapsed, a Line takes the label's place. */
function Group({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="flex flex-col gap-px lg:collapsed:mt-3 lg:collapsed:border-t lg:collapsed:pt-3">
      <div id={id} className="mt-4 mb-2 truncate px-3 text-xs font-medium text-muted-foreground lg:collapsed:sr-only">
        {label}
      </div>
      {children}
    </div>
  );
}

/** A section: 34px, its icon and its words. The current one has the Selected surface. */
function Item({ label, icon: Icon, href, current, trailing }: Section) {
  return (
    <SidebarTip label={label}>
      <Link
        href={href}
        aria-current={current ? "page" : undefined}
        className={cn(
          "flex h-8.5 shrink-0 items-center gap-3 rounded-lg px-3 text-xs font-medium text-foreground transition-colors hover:bg-hover lg:collapsed:justify-center lg:collapsed:px-0",
          current && "bg-selected hover:bg-selected",
        )}
      >
        <Icon aria-hidden className={cn("size-4 shrink-0", !current && "text-muted-foreground")} />
        <span className="min-w-0 flex-1 truncate lg:collapsed:sr-only">{label}</span>
        {trailing && <span className="flex items-center gap-1.5 lg:collapsed:hidden">{trailing}</span>}
      </Link>
    </SidebarTip>
  );
}

function Count({ value }: { value: number }) {
  return <span className="text-tag text-muted-foreground tabular-nums">{value}</span>;
}

function inSection(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export type SidebarCounts = { instances: number; servers: number; failed: number; unreachable: number };

/**
 * The team's counts for the sidebar, from the list endpoints' totals (one row
 * each). Loaded again when the team's stream says an instance or a server
 * changed, after a reconnect, and on every navigation: adding or deleting a
 * server sends nothing on the stream, and both end on another page.
 */
function useCounts(teamId: string | undefined, pathname: string): SidebarCounts | undefined {
  const [counts, setCounts] = useState<SidebarCounts & { teamId: string }>();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const load = useCallback(async () => {
    if (!teamId) return;
    const path = { teamId };
    const answers = await Promise.all([
      api.GET("/teams/{teamId}/instances", { params: { path, query: { limit: 1 } } }),
      api.GET("/teams/{teamId}/servers", { params: { path, query: { limit: 1 } } }),
      api.GET("/teams/{teamId}/servers", { params: { path, query: { limit: 1, status: "failed" } } }),
      api.GET("/teams/{teamId}/servers", { params: { path, query: { limit: 1, status: "unreachable" } } }),
    ]).catch(() => undefined);
    if (!answers || answers.some(({ response }) => !response.ok)) return;
    const [instances, servers, failed, unreachable] = answers.map(({ response }) => totalOf(response));
    setCounts({ teamId, instances, servers, failed, unreachable });
  }, [teamId]);

  useEffect(() => {
    if (!teamId) return;
    const first = setTimeout(load); // after the effect, not inside it
    return () => clearTimeout(first);
  }, [teamId, pathname, load]);
  useEffect(() => () => clearTimeout(timer.current), []);

  useLiveEvents((event) => {
    const relevant =
      event.type === "reset" ||
      (event.type === "changed" && (event.kind === "instance" || event.kind === "server")) ||
      (event.type === "activity" && /^(instance|server)\./.test(event.activity.kind));
    if (!relevant) return;
    // One load for a burst of events.
    clearTimeout(timer.current);
    timer.current = setTimeout(load, 300);
  });

  return counts?.teamId === teamId ? counts : undefined;
}
