"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/kit/confirm-dialog";
import { DataList } from "@/components/kit/data-list";
import { ListHeading } from "@/components/kit/list-heading";
import { StatusPill, statusWords } from "@/components/kit/status-pill";
import { LogPanel } from "@/components/log-panel";
import { StorageDialog, type FolderServer } from "@/components/storage-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field";
import { useHydrated } from "@/hooks/use-hydrated";
import { useRunLog } from "@/hooks/use-run-log";
import { api } from "@/lib/api/client";
import { apiErrorMessage } from "@/lib/api/error-message";
import type { components } from "@/lib/api/schema";
import {
  backupCount,
  KIND_LABELS,
  removalRefusal,
  retentionText,
  storagePlace,
  type Storage,
} from "@/lib/storages";

type Conflict = components["schemas"]["StorageConflictDto"];

/**
 * The team's Settings → Backup storages tab (decision 0011): a row per storage
 * with its name (the default marked), kind, where it is, the scheduled backups
 * it keeps, how many backups it holds and its status. Owners and admins add
 * storages, test their connection, and from a row's "⋯" make one the default,
 * edit it, read a server folder's set-up log, or remove it. Developers see the
 * list. A server folder's status follows its run through the live stream, which
 * refreshes the page.
 */
export function BackupStorages({
  teamId,
  manage,
  storages,
  servers,
}: {
  teamId: string;
  /** Owners and admins: add, test, change and remove. */
  manage: boolean;
  storages: Storage[];
  /** The team's ready servers, for a new server folder. */
  servers: FolderServer[];
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Storage | null>(null);
  const [removing, setRemoving] = useState<Storage | null>(null);
  const [logOf, setLogOf] = useState<Storage | null>(null);
  const [testing, setTesting] = useState<string>();
  const [, startTransition] = useTransition();
  // A server holds one folder: only those without one can take a new one.
  const taken = new Set(storages.flatMap((storage) => (storage.serverFolder ? [storage.serverFolder.serverId] : [])));
  const freeServers = servers.filter((server) => !taken.has(server.id));

  const addButton = (
    <Button variant="outline" disabled={!hydrated} onClick={() => setAdding(true)}>
      Add storage
    </Button>
  );

  /** Test connection: the toast says how it went; the row's status follows. */
  async function test(storage: Storage) {
    setTesting(storage.id);
    try {
      const { data, error, response } = await api.POST("/teams/{teamId}/backup-storages/{storageId}/test", {
        params: { path: { teamId, storageId: storage.id } },
      });
      if (!response.ok || !data) toast.error(`Could not test ${storage.name}: ${apiErrorMessage(error)}`);
      else if (data.ok) toast.success(`${storage.name}: Zillsh wrote to it and cleaned up after itself`);
      else toast.error(`${storage.name}: ${data.error ?? "the test failed"}`);
    } catch {
      toast.error("The dashboard cannot be reached. Try again.");
    } finally {
      setTesting(undefined);
      startTransition(() => router.refresh());
    }
  }

  async function makeDefault(storage: Storage) {
    try {
      const { error, response } = await api.PATCH("/teams/{teamId}/backup-storages/{storageId}", {
        params: { path: { teamId, storageId: storage.id } },
        // The retention as it is: the API keeps what is left out, but the schema wants it.
        body: {
          isDefault: true,
          keepDaily: storage.keepDaily,
          keepWeekly: storage.keepWeekly,
          keepMonthly: storage.keepMonthly,
        },
      });
      if (!response.ok) toast.error(`Could not make ${storage.name} the default: ${apiErrorMessage(error)}`);
      else toast.success(`${storage.name} is the default: instances that follow the default back up to it.`);
    } catch {
      toast.error("The dashboard cannot be reached. Try again.");
    }
    startTransition(() => router.refresh());
  }

  return (
    <div className="flex flex-col gap-3 pt-6">
      <ListHeading
        title="Backup storages"
        count={storages.length}
        description={
          manage
            ? "Where instances' backups go. Each instance backs up to the default unless it picks another in its Settings."
            : "Where instances' backups go. Only owners and admins change them."
        }
        action={manage && storages.length > 0 && addButton}
      />
      <DataList
        kind="secondary"
        columns={[
          {
            header: "Storage",
            cell: (storage) => (
              <span className="inline-flex items-center gap-2">
                <span className="font-medium">{storage.name}</span>
                {storage.isDefault && <Badge variant="outline">Default</Badge>}
              </span>
            ),
          },
          { header: "Kind", cell: (storage) => KIND_LABELS[storage.kind] },
          {
            header: "Where",
            cell: (storage) => (
              <span className="font-mono text-mono text-muted-foreground" title={storagePlace(storage)}>
                {storagePlace(storage)}
              </span>
            ),
          },
          { header: "Keeps", cell: (storage) => retentionText(storage) },
          { header: "Backups", cell: (storage) => storage.backups, align: "end" },
          {
            header: "Status",
            cell: (storage) => (
              <div className="flex items-center justify-between gap-3">
                <StatusPill status={statusWords.storage[storage.status]} />
                {manage && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="shrink-0"
                    aria-label={`Test connection to ${storage.name}`}
                    // A server folder being set up or removed answers 409 busy.
                    disabled={
                      !hydrated ||
                      testing === storage.id ||
                      storage.status === "setting_up" ||
                      storage.status === "removing"
                    }
                    onClick={() => test(storage)}
                  >
                    {testing === storage.id ? "Testing…" : "Test connection"}
                  </Button>
                )}
              </div>
            ),
          },
        ]}
        rows={storages}
        rowKey={(storage) => storage.id}
        rowLabel={(storage) => storage.name}
        rowMenu={
          manage
            ? (storage) => [
                ...(storage.isDefault ? [] : [{ label: "Make default", onClick: () => void makeDefault(storage) }]),
                { label: "Edit…", onClick: () => setEditing(storage) },
                ...(storage.runId && storage.serverFolder
                  ? [{ label: "Set-up log", onClick: () => setLogOf(storage) }]
                  : []),
                {
                  label: "Remove…",
                  destructive: true,
                  onClick: () => setRemoving(storage),
                  ...(storage.isDefault && storages.length > 1
                    ? { disabled: true, reason: "Make another storage the default first" }
                    : {}),
                },
              ]
            : undefined
        }
        empty={
          <div className="flex flex-col items-center gap-3">
            <p>No backup storage yet: instances can&apos;t be backed up.</p>
            {manage && addButton}
          </div>
        }
      />

      {manage && (
        <>
          <StorageDialog teamId={teamId} servers={freeServers} open={adding} onOpenChange={setAdding} />
          <StorageDialog
            teamId={teamId}
            servers={freeServers}
            storage={editing ?? undefined}
            open={editing !== null}
            onOpenChange={(open) => !open && setEditing(null)}
          />
          <RemoveStorageDialog
            teamId={teamId}
            storage={removing}
            onOpenChange={(open) => !open && setRemoving(null)}
          />
          <SetUpLogDialog teamId={teamId} storage={logOf} onClose={() => setLogOf(null)} />
        </>
      )}
    </div>
  );
}

/**
 * Removes a storage, after asking (decision 0011, point 9). One that holds
 * backups needs "Delete its N backups too" ticked: without it, the API refuses.
 * The API's other refusals (instances pick it, it is the default, it is busy)
 * show in the dialog, in its words.
 */
export function RemoveStorageDialog({
  teamId,
  storage,
  onOpenChange,
}: {
  teamId: string;
  /** The storage to remove; null closes the dialog. */
  storage: Storage | null;
  onOpenChange(open: boolean): void;
}) {
  const router = useRouter();
  const id = useId();
  const [deleteBackups, setDeleteBackups] = useState(false);
  // How many backups it holds: the list's count, or more, when the API's refusal says so.
  const [counted, setCounted] = useState<{ id: string; backups: number }>();
  const backups = Math.max(storage?.backups ?? 0, counted?.id === storage?.id ? (counted?.backups ?? 0) : 0);
  const folder = storage?.serverFolder;

  return (
    <ConfirmDialog
      title={`Remove ${storage?.name ?? ""}?`}
      description={
        folder
          ? `Zillsh takes its SFTP user off ${folder.serverName}. The folder stays, with its backups unless they're deleted.`
          : "Zillsh stops using it. Its backups' files stay in it unless they're deleted."
      }
      confirmLabel="Remove storage"
      destructive
      wide={backups > 0}
      disabled={backups > 0 && !deleteBackups}
      open={storage !== null}
      onOpenChange={(open) => {
        // Each opening starts unticked.
        if (!open) {
          setDeleteBackups(false);
          setCounted(undefined);
        }
        onOpenChange(open);
      }}
      onConfirm={async () => {
        if (!storage) return;
        let result;
        try {
          result = await api.DELETE("/teams/{teamId}/backup-storages/{storageId}", {
            params: { path: { teamId, storageId: storage.id } },
            body: { deleteBackups: backups > 0 && deleteBackups },
          });
        } catch {
          throw new Error("The dashboard cannot be reached. Try again.");
        }
        if (!result.response.ok) {
          const conflict = result.response.status === 409 ? (result.error as Partial<Conflict>) : undefined;
          if (conflict?.code === "has_backups" && conflict.backups) {
            // More than the box said: it asks again, with the new count.
            setCounted({ id: storage.id, backups: conflict.backups });
            setDeleteBackups(false);
          }
          throw new Error(removalRefusal(conflict, apiErrorMessage(result.error)));
        }
        toast.success(
          result.data?.runId
            ? `${storage.name} is being removed from ${folder?.serverName ?? "its server"}.`
            : `${storage.name} removed.`,
        );
        router.refresh();
      }}
    >
      {backups > 0 && (
        <Field orientation="horizontal">
          <Checkbox
            id={`${id}-delete`}
            checked={deleteBackups}
            onCheckedChange={setDeleteBackups}
            aria-describedby={`${id}-delete-hint`}
          />
          <FieldContent>
            <FieldLabel htmlFor={`${id}-delete`} className="font-normal">
              Delete its {backupCount(backups)} too
            </FieldLabel>
            <FieldDescription id={`${id}-delete-hint`}>
              It holds {backupCount(backups)}. They are deleted from it and from Zillsh, and can&apos;t be restored
              after. Without this, it stays.
            </FieldDescription>
          </FieldContent>
        </Field>
      )}
    </ConfirmDialog>
  );
}

/** A server folder's latest set-up or removal run, followed to its end. */
function SetUpLogDialog({ teamId, storage, onClose }: { teamId: string; storage: Storage | null; onClose(): void }) {
  const folder = storage?.serverFolder;
  const log = useRunLog(teamId, folder?.serverId ?? "", storage?.runId ?? null, storage !== null && !!folder);
  return (
    <Dialog open={storage !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Set-up log of {storage?.name}</DialogTitle>
          <DialogDescription>
            The latest run of backup_folder on {folder?.serverName}, which sets the folder up or takes it down.
          </DialogDescription>
        </DialogHeader>
        <LogPanel
          log={log?.log ?? ""}
          label={`Set-up log of ${storage?.name ?? ""}`}
          empty={log ? "Waiting for output…" : "Loading the log…"}
        />
        <DialogFooter>
          <DialogClose render={<Button type="button" variant="outline" />}>Close</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
