"use client";

import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldContent, FieldDescription, FieldLabel, FieldTitle } from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useApiCall } from "@/hooks/use-api-call";
import { useHydrated } from "@/hooks/use-hydrated";
import { api } from "@/lib/api/client";
import type { components } from "@/lib/api/schema";
import { contentsWords } from "@/lib/backups";
import type { FinalBackupStorage } from "@/lib/storages";

type Backup = components["schemas"]["BackupDto"];

/**
 * Back up now… (decision 0015): with the filestore, the default, or the database
 * only, as Odoo's database manager asks, each in a line saying what it holds and
 * how it downloads. `storage` is where it goes, the instance's or the team's
 * default. `onQueued` gets the queued backup once the dialog has closed.
 */
export function BackUpNowDialog({
  teamId,
  instance,
  storage,
  open,
  onOpenChange,
  onQueued,
}: {
  teamId: string;
  instance: { id: string; name: string };
  storage: FinalBackupStorage;
  open: boolean;
  onOpenChange(open: boolean): void;
  onQueued(backup: Backup): void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg" showCloseButton={false}>
        {/* Mounted only while open: every opening starts from the default, with the filestore. */}
        {open && (
          <BackUpForm
            teamId={teamId}
            instance={instance}
            storage={storage}
            onClose={() => onOpenChange(false)}
            onQueued={onQueued}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

type Contents = keyof typeof contentsWords;

function BackUpForm({
  teamId,
  instance,
  storage,
  onClose,
  onQueued,
}: {
  teamId: string;
  instance: { id: string; name: string };
  storage: FinalBackupStorage;
  onClose(): void;
  onQueued(backup: Backup): void;
}) {
  const hydrated = useHydrated();
  const id = useId();
  const [contents, setContents] = useState<Contents>("full");
  const { pending, error, run } = useApiCall();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    run(
      () =>
        api.POST("/teams/{teamId}/instances/{instanceId}/backups", {
          params: { path: { teamId, instanceId: instance.id } },
          body: { filestore: contents === "full" },
        }),
      (backup) => {
        onClose();
        onQueued(backup);
      },
    );
  }

  const option = (value: Contents, description: string) => (
    <FieldLabel htmlFor={`${id}-${value}`}>
      <Field orientation="horizontal">
        <RadioGroupItem id={`${id}-${value}`} value={value} />
        <FieldContent>
          <FieldTitle>{contentsWords[value]}</FieldTitle>
          <FieldDescription>{description}</FieldDescription>
        </FieldContent>
      </Field>
    </FieldLabel>
  );

  return (
    <form method="post" onSubmit={onSubmit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>Back up {instance.name} now</DialogTitle>
        <DialogDescription>
          {storage ? `To ${storage.name}. ` : ""}Choose what it holds, as in Odoo&apos;s database manager.
        </DialogDescription>
      </DialogHeader>
      <RadioGroup aria-label="Contents" value={contents} onValueChange={(value) => setContents(value as Contents)}>
        {option(
          "full",
          "The database and its filestore, the attachments. Downloads as Odoo's zip, which includes the filestore.",
        )}
        {option(
          "database",
          "No filestore: smaller and quicker. Downloads in pg_dump's custom format. Restored, an instance keeps its own filestore.",
        )}
      </RadioGroup>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />} disabled={pending}>
          Cancel
        </DialogClose>
        <Button type="submit" disabled={!hydrated || pending}>
          {pending ? "Queuing…" : "Back up now"}
        </Button>
      </DialogFooter>
    </form>
  );
}
