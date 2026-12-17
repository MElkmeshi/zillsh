"use client";

import { History } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Tag } from "@/components/kit/instance-pills";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useHydrated } from "@/hooks/use-hydrated";
import { api } from "@/lib/api/client";
import { apiErrorMessage } from "@/lib/api/error-message";
import type { components } from "@/lib/api/schema";

type User = components["schemas"]["OdooUserDto"];
type Instance = Pick<components["schemas"]["InstanceDetailDto"], "id" | "name">;
/** The users as read, or why they could not be. */
type Listed = { users: User[]; truncated: boolean } | { error: string };

const unreachable = "The dashboard cannot be reached. Try again.";

/** Whether every word of `query` is in the user's login or name, in any case. */
export function userMatches(user: User, query: string): boolean {
  const text = `${user.login} ${user.name}`.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => text.includes(word));
}

/** `url` when it is an http or https address, the only kind the new tab is sent to; otherwise null. */
export function webAddress(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.href : null;
  } catch {
    return null;
  }
}

/**
 * "Log in as…": picks one of the instance's active Odoo users, admin first, and
 * opens Odoo in a new tab logged in as them, through a one-time link (T-107).
 * The users are read from the database each time it opens.
 */
export function LoginAsDialog({
  teamId,
  instance,
  open,
  onOpenChange,
}: {
  teamId: string;
  instance: Instance;
  open: boolean;
  onOpenChange(open: boolean): void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg" showCloseButton={false}>
        {/* Mounted only while open: every opening reads the users afresh. */}
        {open && <LoginAsForm teamId={teamId} instance={instance} onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function LoginAsForm({ teamId, instance, onClose }: { teamId: string; instance: Instance; onClose(): void }) {
  const hydrated = useHydrated();
  const path = { teamId, instanceId: instance.id };
  const [listed, setListed] = useState<Listed>();
  const [reads, setReads] = useState(0);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string>(); // a login
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  // Set in the click itself, so a double click makes one link.
  const busy = useRef(false);

  useEffect(() => {
    let current = true;
    api
      .GET("/teams/{teamId}/instances/{instanceId}/odoo-users", { params: { path: { teamId, instanceId: instance.id } } })
      .then(({ data, error }) => {
        if (!current) return;
        if (!data) return setListed({ error: apiErrorMessage(error) });
        setListed({ users: data.users, truncated: data.truncated });
        setSelected(data.users[0]?.login);
      })
      .catch(() => current && setListed({ error: unreachable }));
    return () => {
      current = false;
    };
  }, [teamId, instance.id, reads]);

  function readAgain() {
    setListed(undefined);
    setReads((count) => count + 1);
  }

  const users = listed && "users" in listed ? listed.users : [];
  const shown = users.map((user, index) => ({ user, index })).filter(({ user }) => userMatches(user, search));
  const chosen = shown.find(({ user }) => user.login === selected)?.user;

  function logIn() {
    if (!chosen || busy.current) return;
    setError(undefined);
    // Opened here, in the click: a browser blocks a tab opened after the request's await.
    const tab = window.open("", "_blank");
    if (!tab) {
      setError("Your browser blocked the new tab. Allow pop-ups for this dashboard, then log in again.");
      return;
    }
    tab.opener = null;
    try {
      tab.document.title = `Logging in to ${instance.name}…`;
    } catch {
      // Only a title for the moment it is blank.
    }
    busy.current = true;
    setPending(true);
    // The link is a secret until used: it goes straight to the tab, never into state.
    api
      .POST("/teams/{teamId}/instances/{instanceId}/login-links", { params: { path }, body: { login: chosen.login } })
      .then(({ data, error, response }) => {
        const url = data ? webAddress(data.url) : null;
        if (url && !tab.closed) {
          tab.location.replace(url);
          onClose();
          return;
        }
        tab.close();
        if (data) setError(url ? "The new tab was closed before Odoo opened in it." : "Zillsh's link is not a web address, so it was not opened.");
        else {
          setError(apiErrorMessage(error));
          // The user was deactivated or renamed since the list was read.
          if (response.status === 400) readAgain();
        }
      })
      .catch(() => {
        tab.close();
        setError(unreachable);
      })
      .finally(() => {
        busy.current = false;
        setPending(false);
      });
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    logIn();
  }

  // Enter in the search logs in as the selected user, as the button does.
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    logIn();
  }

  const selectedIndex = shown.find(({ user }) => user.login === selected)?.index;

  return (
    <form method="post" onSubmit={onSubmit} className="grid min-w-0 gap-4">
      <DialogHeader>
        <DialogTitle>Log in to {instance.name} as…</DialogTitle>
        <DialogDescription>
          One of its active Odoo users, admin first. Odoo opens in a new tab, logged in as them.
        </DialogDescription>
      </DialogHeader>
      <div className="overflow-hidden rounded-lg border">
        <Command
          shouldFilter={false}
          disablePointerSelection
          label="Search users"
          value={selectedIndex === undefined ? "" : String(selectedIndex)}
          onValueChange={(value) => setSelected(value ? users[Number(value)]?.login : undefined)}
          onKeyDown={onKeyDown}
        >
          <CommandInput placeholder="Search by name or login" value={search} onValueChange={setSearch} />
          {listed && "users" in listed && (
            <CommandList label="Users" className="max-h-72">
              <CommandEmpty>{search.trim() ? "No user matches the search." : "The database has no active users."}</CommandEmpty>
              {shown.map(({ user, index }) => (
                <CommandItem
                  key={index}
                  value={String(index)}
                  onSelect={() => setSelected(user.login)}
                  className="gap-3 hover:bg-hover"
                >
                  {/* Untrusted text, shown as text: each cut short, its title whole, isolated from the other's direction. */}
                  {user.name && (
                    <bdi title={user.name} className="max-w-3/5 min-w-0 shrink-0 truncate">
                      {user.name}
                    </bdi>
                  )}
                  {user.name && <span className="sr-only">, </span>}
                  <bdi title={user.login} className="min-w-0 flex-1 truncate text-muted-foreground">
                    {user.login}
                  </bdi>
                  {user.kind === "portal" && (
                    <>
                      <span className="sr-only">, </span>
                      <Tag label="Portal" className="shrink-0 bg-status-neutral-surface text-status-neutral-text" />
                    </>
                  )}
                </CommandItem>
              ))}
            </CommandList>
          )}
        </Command>
        {!listed && (
          <p role="status" className="px-3 py-6 text-center text-muted-foreground">
            Reading the users…
          </p>
        )}
        {listed && "error" in listed && (
          <div role="alert" className="flex flex-col items-center gap-3 px-3 py-6 text-center">
            <p className="text-destructive">{listed.error}</p>
            <Button type="button" variant="outline" size="sm" onClick={readAgain}>
              Try again
            </Button>
          </div>
        )}
      </div>
      {listed && "users" in listed && listed.truncated && (
        <p className="text-muted-foreground">
          It has more than 1,000 active users: the first 1,000 are listed, internal users before portal ones.
        </p>
      )}
      <p className="flex items-center gap-2 text-muted-foreground">
        <History aria-hidden className="size-4 shrink-0" />
        The login is recorded in Activity, under your name.
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
        <Button type="submit" disabled={!hydrated || pending || !chosen}>
          {pending ? "Logging in…" : "Log in"}
        </Button>
      </DialogFooter>
    </form>
  );
}
