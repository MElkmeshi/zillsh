"use client";

import { ArrowUpRight, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { Fragment, useId, useSyncExternalStore, type ReactNode } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useHydrated } from "@/hooks/use-hydrated";
import { cn } from "@/lib/utils";
import { ActionsMenu, type Action, type MenuItem } from "./actions-menu";
import { usePageActions } from "./commands";
import { RecordTabs, type RecordTab } from "./record-tabs";

export type Crumb = { label: string; href?: string };

/** One property of a record: an icon and a value, named for screen readers and on hover. */
export type RecordProperty = { icon: LucideIcon; label: string; value: ReactNode };

/**
 * Always in this order, at the end of the title's line: the secondary actions, the
 * one primary action, then a "⋯" menu with the rest. Delete and remove go only in
 * the menu, as destructive items, which it puts last. On a phone, a secondary
 * action marked `menuOnPhone` is the menu's first item instead.
 */
export type PageActions = { primary?: Action; secondary?: Action[]; menu?: MenuItem[] };

export type PageHeaderProps = {
  /**
   * Down to this page, without the team, which the sidebar shows: "Instances", or
   * "Instances / shop". The last one is this page and has no href. Shown only when
   * the page has a parent.
   */
  breadcrumb: Crumb[];
  /** The page's heading (its h1): the last crumb, unless it says more ("Set up Ops"). */
  title?: string;
  /** Status and tags (Production, edition), beside the title. */
  pills?: ReactNode;
  /** One line on what the page is for. */
  description?: ReactNode;
  /** A record's version, server, host name…, each an icon and a value, in place of a description. */
  properties?: RecordProperty[];
  actions?: PageActions;
  tabs?: RecordTab[];
};

/**
 * The top of every page, exactly one per page, on the ground above its cards: the
 * breadcrumb, the title with its pills and the page's actions on one line, a
 * description or a record's properties, then a record's tabs. It scrolls away; only
 * the top bar sticks. Its actions are the page's actions in the command menu too,
 * in the same order.
 */
export function PageHeader({ breadcrumb, title, pills, description, properties, actions, tabs }: PageHeaderProps) {
  usePageActions([
    ...(actions?.secondary ?? []),
    ...(actions?.primary ? [actions.primary] : []),
    ...(actions?.menu ?? []),
  ]);
  const hasActions = Boolean(actions?.primary || actions?.secondary?.length || actions?.menu?.length);
  const last = breadcrumb.length - 1;
  // On a phone the actions marked so move into "⋯", first; the command menu keeps them where they were.
  const phone = usePhone();
  const secondary = (actions?.secondary ?? []).filter((action) => !(phone && action.menuOnPhone));
  const menu = [...(phone ? (actions?.secondary ?? []).filter((action) => action.menuOnPhone) : []), ...(actions?.menu ?? [])];

  return (
    <div data-page-header className="flex flex-col gap-2 pb-2">
      {last > 0 && (
        <nav aria-label="Breadcrumb">
          <ol className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
            {breadcrumb.map((crumb, index) => (
              <Fragment key={`${index}-${crumb.label}`}>
                {index > 0 && (
                  <li aria-hidden className="shrink-0 text-faint">
                    /
                  </li>
                )}
                <li className={cn("flex", index === last ? "min-w-0" : "shrink-0")}>
                  {crumb.href ? (
                    <Link href={crumb.href} className="hover:text-foreground hover:underline">
                      {crumb.label}
                    </Link>
                  ) : (
                    <span aria-current={index === last ? "page" : undefined} className="truncate">
                      {crumb.label}
                    </span>
                  )}
                </li>
              </Fragment>
            ))}
          </ol>
        </nav>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="text-title [overflow-wrap:anywhere] max-md:text-2xl">{title ?? breadcrumb[last].label}</h1>
          {/* On the ground a tag has a hairline: its surface is close to Rail. */}
          {pills && <div className="flex flex-wrap items-center gap-2 **:data-tag:inset-ring **:data-tag:inset-ring-border">{pills}</div>}
        </div>
        {hasActions && (
          <div data-page-actions className="flex shrink-0 items-center gap-2">
            {/* One group: moving from one disabled action to the next swaps their reasons at once. */}
            <TooltipProvider>
              {secondary.map((action) => (
                <ActionButton key={action.label} action={action} />
              ))}
              {actions?.primary && <ActionButton action={actions.primary} primary />}
            </TooltipProvider>
            {menu.length > 0 && <ActionsMenu label="More actions" items={menu} />}
          </div>
        )}
      </div>
      {description && <p className="text-muted-foreground">{description}</p>}
      {properties && properties.length > 0 && (
        <dl aria-label="Properties" className="flex flex-wrap items-center gap-x-5 gap-y-1 text-muted-foreground">
          {properties.map(({ icon: Icon, label, value }) => (
            <div key={label} title={label} className="flex min-w-0 items-center gap-1.5">
              <dt>
                <Icon aria-hidden className="size-4 shrink-0" />
                <span className="sr-only">{label}</span>
              </dt>
              <dd className="min-w-0 truncate">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {tabs && tabs.length > 0 && <RecordTabs tabs={tabs} className="mt-3" />}
    </div>
  );
}

/** Below Tailwind's `sm`, 640px: a phone. False in the server's HTML and until hydrated. */
const phoneQuery = "(max-width: 639.98px)";

// Every browser has matchMedia; jsdom, in unit tests, has not, and is no phone.
const phoneMedia = () => (typeof window.matchMedia === "function" ? window.matchMedia(phoneQuery) : undefined);

function subscribePhone(onChange: () => void) {
  const query = phoneMedia();
  query?.addEventListener("change", onChange);
  return () => query?.removeEventListener("change", onChange);
}

function usePhone() {
  return useSyncExternalStore(
    subscribePhone,
    () => phoneMedia()?.matches ?? false,
    () => false,
  );
}

function ActionButton({ action, primary = false }: { action: Action; primary?: boolean }) {
  const hydrated = useHydrated();
  const reasonId = useId();
  const variant = primary ? "default" : "outline";
  const marks = {
    ...(primary ? { "data-primary-action": "" } : {}),
    ...(action.shortcut ? { "aria-keyshortcuts": action.shortcut } : {}),
  };

  if (action.href && !action.disabled) {
    if (/^https?:\/\//.test(action.href)) {
      return (
        <a href={action.href} target="_blank" rel="noreferrer" className={buttonVariants({ variant })} {...marks}>
          {action.label}
          <ArrowUpRight aria-hidden />
        </a>
      );
    }
    return (
      <Link href={action.href} className={buttonVariants({ variant })} {...marks}>
        {action.label}
      </Link>
    );
  }
  if (hydrated && action.disabled && action.reason) {
    // Why it is disabled: it stays focusable (aria-disabled), says why on hover and
    // on focus, and has the reason as its description for screen readers.
    return (
      <>
        <span id={reasonId} hidden>
          {action.reason}
        </span>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant={variant}
                disabled
                focusableWhenDisabled
                aria-describedby={reasonId}
                // As a disabled button looks: half opacity, and no hover.
                className={cn(
                  "aria-disabled:cursor-default aria-disabled:opacity-50",
                  primary ? "aria-disabled:hover:bg-primary" : "aria-disabled:hover:bg-background",
                )}
                {...marks}
              />
            }
          >
            {action.label}
          </TooltipTrigger>
          <TooltipContent side="bottom">{action.reason}</TooltipContent>
        </Tooltip>
      </>
    );
  }
  return (
    <Button
      type="button"
      variant={variant}
      // Disabled until hydrated, so an early click is not silently lost.
      disabled={!hydrated || action.disabled || !action.onClick}
      onClick={action.onClick}
      {...marks}
    >
      {action.label}
    </Button>
  );
}
