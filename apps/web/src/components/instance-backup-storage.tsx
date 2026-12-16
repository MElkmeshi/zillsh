"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { FormFooter } from "@/components/kit/form-footer";
import { FormSection } from "@/components/kit/form-section";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useApiCall } from "@/hooks/use-api-call";
import { useDirtyForm } from "@/hooks/use-dirty-form";
import { api } from "@/lib/api/client";
import { storageOf, type Storage } from "@/lib/storages";

/** A storage as the picker offers it. */
export type PickableStorage = Pick<Storage, "id" | "name" | "isDefault" | "status">;

/** An option's words: the name, and why it can't take backups now, when it can't. */
function optionText(storage: PickableStorage) {
  const why: Partial<Record<Storage["status"], string>> = {
    untested: "untested",
    setting_up: "being set up",
    failed: "its set-up failed",
    removing: "being removed",
  };
  return why[storage.status] ? `${storage.name} (${why[storage.status]})` : storage.name;
}

/**
 * The Backups section of an instance's Settings tab: the storage its backups go
 * to, "Default (<name>)", which follows the team's default wherever it moves, or
 * one of the team's storages (decision 0011, point 5). Its backups made before a
 * change stay where they are. Owners and admins change it; saving queues nothing.
 */
export function InstanceBackupStorage({
  teamId,
  instance,
  storages,
  canPick,
}: {
  teamId: string;
  instance: { id: string; name: string; backupStorageId: string | null };
  storages: PickableStorage[];
  canPick: boolean;
}) {
  const router = useRouter();
  const id = useId();
  const { formRef, dirty, reset, markSaved } = useDirtyForm();
  const { pending, error, run } = useApiCall();
  const [saved, setSaved] = useState<string>();
  const fallback = storageOf(null, storages);
  const current = storageOf(instance.backupStorageId, storages);
  // A storage being removed can't be picked, unless it is the one picked now.
  const offered = storages.filter((storage) => storage.status !== "removing" || storage.id === instance.backupStorageId);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const picked = String(new FormData(event.currentTarget).get("backupStorageId")) || null;
    setSaved(undefined);
    run(
      () =>
        api.PATCH("/teams/{teamId}/instances/{instanceId}", {
          params: { path: { teamId, instanceId: instance.id } },
          body: { backupStorageId: picked },
        }),
      () => {
        markSaved();
        const to = storageOf(picked, storages);
        setSaved(
          picked
            ? `${instance.name}'s next backups go to ${to?.name}.`
            : `${instance.name}'s next backups go to the default${to ? `, ${to.name}` : ""}.`,
        );
        router.refresh();
      },
    );
  }

  if (storages.length === 0) {
    return (
      <FormSection title="Backups" description="Where its backups go.">
        <p className="text-muted-foreground">
          The team has no backup storage yet.{" "}
          <Link href={`/teams/${teamId}/settings/backup-storage`} className="font-medium text-primary hover:underline">
            Add one in Settings
          </Link>
          .
        </p>
      </FormSection>
    );
  }

  return (
    <form method="post" ref={formRef} onSubmit={onSubmit} className="flex flex-col gap-4">
      <FormSection
        title="Backups"
        description="Where its backups go: the team's default, wherever it moves, or a storage of its own. Backups made before a change stay where they are."
      >
        {saved && !dirty && (
          <p role="status" className="text-muted-foreground">
            {saved}
          </p>
        )}
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <Field>
          <FieldLabel htmlFor={`${id}-storage`}>Backup storage</FieldLabel>
          <NativeSelect
            id={`${id}-storage`}
            name="backupStorageId"
            className="w-full"
            defaultValue={current && instance.backupStorageId ? current.id : ""}
            disabled={!canPick || pending}
            aria-describedby={`${id}-storage-hint`}
          >
            <NativeSelectOption value="">
              {fallback ? `Default (${fallback.name})` : "Default (none yet)"}
            </NativeSelectOption>
            {offered.map((storage) => (
              <NativeSelectOption key={storage.id} value={storage.id}>
                {optionText(storage)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <FieldDescription id={`${id}-storage-hint`}>
            {canPick ? (
              <>
                Only a ready storage takes backups. The team&apos;s storages are in{" "}
                <Link href={`/teams/${teamId}/settings/backup-storage`} className="font-medium text-primary hover:underline">
                  Settings
                </Link>
                .
              </>
            ) : (
              "Only owners and admins change it."
            )}
          </FieldDescription>
        </Field>
      </FormSection>
      {canPick && (
        <FormFooter
          dirty={dirty}
          saving={pending}
          onlyWhenDirty
          onCancel={() => {
            reset();
            setSaved(undefined);
          }}
        />
      )}
    </form>
  );
}
