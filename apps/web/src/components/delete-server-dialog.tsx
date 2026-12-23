"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/kit/confirm-dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field";
import { api } from "@/lib/api/client";
import { orThrow } from "@/lib/api/error-message";
import { PROVIDER_NAMES, type Provider } from "@/lib/providers";

/** What removing the cluster does, in the dialog and the danger zone. */
export const CLUSTER_REMOVAL =
  "The team stops using this cluster, and can add it again. Nothing in the cluster itself changes. Its instances have to be removed first.";

/**
 * Asks before deleting a server, then opens the servers list. The same dialog
 * for the list's row menu, the server's "⋯" menu and its danger zone.
 *
 * A server Zillsh created at a provider offers "Also delete the machine at
 * Hetzner", off by default (decision 0012, M23): ticked, the API deletes the
 * machine and its firewall there once the server is gone. When the provider
 * doesn't, the server is deleted all the same, and a toast that stays until
 * closed names the machine and what is left to delete in the provider's console.
 *
 * The cluster Zillsh runs in is removed from Zillsh alone; nothing in it changes.
 */
export function DeleteServerDialog({
  teamId,
  server,
  trigger,
  open,
  onOpenChange,
}: {
  teamId: string;
  server: { id: string; name: string; kind: "ssh" | "cluster"; provider?: Provider | null; providerId?: string | null };
  trigger?: ReactNode;
  open?: boolean;
  onOpenChange?(open: boolean): void;
}) {
  const router = useRouter();
  const id = useId();
  const [deleteMachine, setDeleteMachine] = useState(false);
  const provider = server.provider ? PROVIDER_NAMES[server.provider] : null;
  const cluster = server.kind === "cluster";

  return (
    <ConfirmDialog
      title={`${cluster ? "Remove" : "Delete"} ${server.name}?`}
      description={
        cluster
          ? CLUSTER_REMOVAL
          : provider
            ? `Zillsh forgets this server and its key. Its machine keeps running at ${provider}, and is billed, unless you delete it too.`
            : "Zillsh forgets this server and its key. Nothing on the server itself changes: remove Zillsh's key from its authorized_keys yourself."
      }
      confirmLabel={cluster ? "Remove cluster" : deleteMachine ? "Delete server and machine" : "Delete server"}
      destructive
      wide={provider !== null}
      trigger={trigger}
      open={open}
      onOpenChange={(next) => {
        // Each opening starts with the box off.
        if (!next) setDeleteMachine(false);
        onOpenChange?.(next);
      }}
      onConfirm={async () => {
        const removed = await orThrow(
          api.DELETE("/teams/{teamId}/servers/{serverId}", {
            params: { path: { teamId, serverId: server.id } },
            ...(deleteMachine && { body: { deleteMachine: true } }),
          }),
        );
        if (removed && !removed.machineDeleted) {
          const left = removed.machineId ? `its machine ${removed.machineId}` : "its firewall";
          toast.error(`${server.name} is deleted from Zillsh, but ${left} at ${provider} isn't.`, {
            description: removed.error,
            duration: Infinity,
            closeButton: true,
          });
        }
        router.push(`/teams/${teamId}/servers`);
        router.refresh();
      }}
    >
      {provider && (
        <Field orientation="horizontal">
          <Checkbox
            id={`${id}-machine`}
            checked={deleteMachine}
            onCheckedChange={(on) => setDeleteMachine(on)}
            aria-describedby={`${id}-machine-hint`}
          />
          <FieldContent>
            <FieldLabel htmlFor={`${id}-machine`} className="font-normal">
              Also delete the machine at {provider}
            </FieldLabel>
            <FieldDescription id={`${id}-machine-hint`}>
              {server.providerId
                ? `The machine ${server.providerId} and its firewall, with everything on them. This can't be undone.`
                : `Its firewall, if ${provider} has one for it: no machine was created yet.`}
            </FieldDescription>
          </FieldContent>
        </Field>
      )}
    </ConfirmDialog>
  );
}
