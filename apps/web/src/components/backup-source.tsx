"use client";

import { CircleAlert, GitBranch } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api/client";
import { apiErrorMessage } from "@/lib/api/error-message";
import type { components } from "@/lib/api/schema";

export type BackupPreviewDto = components["schemas"]["BackupInstanceDto"];
type Repository = components["schemas"]["BackupRepositoryDto"];

/**
 * What a backup brings to a new instance (GET …/backups/:id/instance): asked when
 * the choice changes, undefined until it answers, with the API's message when it
 * refuses.
 */
export function useBackupPreview(
  teamId: string,
  backupId: string | null,
): { preview?: BackupPreviewDto; error?: string } | undefined {
  const [answer, setAnswer] = useState<{ id: string; preview?: BackupPreviewDto; error?: string }>();

  useEffect(() => {
    if (!backupId) return;
    let stopped = false;
    api
      .GET("/teams/{teamId}/backups/{backupId}/instance", { params: { path: { teamId, backupId } } })
      .then(({ data, error }) => {
        if (!stopped) setAnswer(data ? { id: backupId, preview: data } : { id: backupId, error: apiErrorMessage(error) });
      })
      .catch(() => !stopped && setAnswer({ id: backupId, error: "The dashboard cannot be reached. Try again." }));
    return () => {
      stopped = true;
    };
  }, [teamId, backupId]);

  return answer?.id === backupId ? answer : undefined;
}

/** "main at c0ffee1", or "main, at its head" when the backup recorded no commit. */
const where = (repository: Repository) =>
  repository.commit ? (
    <>
      {repository.branch} at <span className="font-mono text-mono">{repository.commit.slice(0, 7)}</span>
    </>
  ) : (
    `${repository.branch}, at its head`
  );

/** A line marked with an icon and a word, so it never depends on color: Missing, or Database only. */
function Marked({ word, children }: { word: string; children: ReactNode }) {
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-1.5">
      <span className="inline-flex items-center gap-1 self-center font-medium text-status-warning-text">
        <CircleAlert aria-hidden className="size-3.5 shrink-0" />
        {word}
      </span>
      <span className="text-muted-foreground">{children}</span>
    </span>
  );
}

/**
 * A backup's preview in New instance (decision 0015, points 10 to 14): the Odoo
 * version it runs, its contents (a database-only one says attachments will be
 * missing), its repositories in order at their commits, a missing one marked and
 * left out, and whether it brings settings. A backup from before Zillsh recorded
 * any of it says where the rest comes from.
 */
export function BackupPreview({ preview }: { preview: BackupPreviewDto }) {
  return (
    <div data-backup-preview className="grid gap-3 rounded-lg border p-4">
      <ul aria-label="What it brings" className="grid gap-1.5">
        <li>
          {preview.odooVersion
            ? `Odoo ${preview.odooVersion}, which the new instance runs.`
            : "No Odoo version recorded: pick the one it ran, under Instance."}
        </li>
        <li>
          {preview.filestore ? (
            "Its database and filestore."
          ) : (
            <Marked word="Database only">
              The new instance starts with an empty filestore, so attachments will be missing.
            </Marked>
          )}
        </li>
        <li>
          {preview.settings
            ? "Its odoo.conf lines and requirements.txt."
            : "No odoo.conf lines or requirements.txt of its own."}
        </li>
        {!preview.recorded && (
          <li className="text-muted-foreground">
            {preview.odooVersion
              ? "This backup is from before Zillsh recorded an instance's code: the repositories and settings are its instance's, as they are now."
              : "This backup is from before Zillsh recorded an instance's code, and its instance is removed: it starts with no repositories. Attach them afterwards."}
          </li>
        )}
      </ul>
      {preview.repositories.length > 0 && (
        <ul aria-label="Repositories" className="grid gap-1.5 border-t pt-3">
          {preview.repositories.map((repository) => (
            <li
              key={repository.url}
              data-missing={repository.missing || undefined}
              className="flex min-w-0 flex-wrap items-baseline gap-x-2"
            >
              <GitBranch aria-hidden className="size-3.5 shrink-0 self-center text-muted-foreground" />
              <span className="font-medium">{repository.name}</span>
              <span className="text-muted-foreground">{where(repository)}</span>
              {repository.missing && (
                <Marked word="Missing">
                  No repository of the team has this URL any more: it is left out. Attach it afterwards.
                </Marked>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * After New instance from a backup, in place of the admin login: its users and
 * passwords are the backup's, so there is none to show. The repositories the 201
 * left out (`missingRepositories`) are named, to attach afterwards. Continue, or
 * Escape, opens the instance.
 */
export function CreatedFromBackupDialog({
  created,
  onContinue,
}: {
  /** The new instance's name and what was left out; null keeps the dialog closed. */
  created: { name: string; missing: Repository[] } | null;
  onContinue(): void;
}) {
  return (
    <AlertDialog open={created !== null} onOpenChange={(open) => !open && onContinue()}>
      <AlertDialogContent className="sm:max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle>{created?.name} starts from the backup</AlertDialogTitle>
          <AlertDialogDescription>
            Its users and passwords are the backup&apos;s, so Zillsh made no admin password: log in to Odoo as on the
            instance it came from.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {created && created.missing.length > 0 && (
          <div className="grid gap-2 text-sm">
            <p>Left out, as no repository of the team has its URL any more. Attach it from the Repositories tab:</p>
            <ul aria-label="Left out" className="grid gap-1">
              {created.missing.map((repository) => (
                <li key={repository.url}>
                  <span className="font-medium">{repository.name}</span>{" "}
                  <span className="text-muted-foreground">{where(repository)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <AlertDialogFooter>
          <Button type="button" onClick={onContinue}>
            Continue
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
