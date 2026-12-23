"use client";

import { TriangleAlert } from "lucide-react";
import { useId, useState, useTransition, type FormEvent } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useHydrated } from "@/hooks/use-hydrated";
import { api } from "@/lib/api/client";
import type { components } from "@/lib/api/schema";
import { fieldErrors } from "@/lib/field-errors";

type Server = components["schemas"]["ServerDto"];
type Edit = components["schemas"]["EditServerDto"];

const FIELDS = ["name", "host", "port", "user"] as const;
type FieldName = (typeof FIELDS)[number];

/** The words before saving a new connection: the key is confirmed again, then a bootstrap. */
export const NEW_CONNECTION = "Zillsh will ask you to confirm the new host key, then bootstrap again.";
/** And for a new address: DNS is the user's to change. */
export const NEW_ADDRESS = "Each instance's domain must point to the new address in DNS.";

/**
 * Edit a server: its name, and its connection (host, SSH port, SSH user), for
 * owners and admins. "This server" and a cluster edit only their name. A changed connection
 * says first that Zillsh will ask to confirm the new host key, then bootstrap
 * again (the API clears the key and makes the server New); a changed host also
 * that DNS must follow. Only what changed is sent. The API's refusals show
 * under their field, or over the footer (a run queued or running: 409).
 */
export function EditServerDialog({
  teamId,
  server,
  open,
  onOpenChange,
  onSaved,
}: {
  teamId: string;
  server: Server;
  open: boolean;
  onOpenChange(open: boolean): void;
  onSaved(server: Server): void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg" showCloseButton={false}>
        {/* Mounted only while open: every opening starts from the server as it is. */}
        {open && (
          <EditServerForm
            teamId={teamId}
            server={server}
            onSaved={(saved) => {
              onOpenChange(false);
              onSaved(saved);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function EditServerForm({
  teamId,
  server,
  onSaved,
}: {
  teamId: string;
  server: Server;
  onSaved(server: Server): void;
}) {
  const hydrated = useHydrated();
  const id = useId();
  const [values, setValues] = useState({
    name: server.name,
    host: server.host ?? "",
    port: String(server.port ?? ""),
    user: server.user ?? "",
  });
  const nameOnly = server.thisServer || server.kind === "cluster";
  const [errors, setErrors] = useState<ReturnType<typeof fieldErrors<FieldName>>>();
  const [pending, startTransition] = useTransition();

  // Partial: the schema marks `port` required for its documented default (22), but the API takes any of them.
  const changes: Partial<Edit> = {};
  if (values.name.trim() !== server.name) changes.name = values.name.trim();
  if (!nameOnly) {
    if (values.host.trim() !== server.host) changes.host = values.host.trim();
    if (Number(values.port) !== server.port) changes.port = Number(values.port);
    if (values.user.trim() !== server.user) changes.user = values.user.trim();
  }
  const changed = Object.keys(changes).length > 0;
  const newConnection = changes.host !== undefined || changes.port !== undefined || changes.user !== undefined;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!changed) return;
    setErrors(undefined);
    startTransition(async () => {
      try {
        const { data, error, response } = await api.PATCH("/teams/{teamId}/servers/{serverId}", {
          params: { path: { teamId, serverId: server.id } },
          body: changes as Edit,
        });
        if (!response.ok || !data) {
          // A 409 names no field: a taken name goes under Name, a run in progress over the footer.
          setErrors(fieldErrors(error, FIELDS, (message) => (/named/.test(message) ? "name" : undefined)));
          return;
        }
        onSaved(data);
      } catch {
        setErrors({ byField: {}, form: ["The dashboard cannot be reached. Try again."] });
      }
    });
  }

  const set = (field: FieldName) => (event: { target: { value: string } }) =>
    setValues((current) => ({ ...current, [field]: event.target.value }));
  const error = (field: FieldName) => errors?.byField[field]?.join(" ");
  const invalid = (field: FieldName) => (error(field) ? true : undefined);
  const describedBy = (field: FieldName, hint?: string) =>
    [hint, error(field) && `${id}-${field}-error`].filter(Boolean).join(" ") || undefined;
  const fieldError = (field: FieldName) =>
    error(field) && <FieldError id={`${id}-${field}-error`}>{error(field)}</FieldError>;

  return (
    <form method="post" onSubmit={onSubmit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>Edit {server.name}</DialogTitle>
        <DialogDescription>
          {server.thisServer
            ? "This server is the machine Zillsh runs on: only its name changes."
            : server.kind === "cluster"
              ? "This is the cluster Zillsh runs in: only its name changes."
              : "Its name, and where and as whom Zillsh connects."}
        </DialogDescription>
      </DialogHeader>
      <Field data-invalid={invalid("name")}>
        <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
        <Input
          id={`${id}-name`}
          required
          maxLength={64}
          value={values.name}
          onChange={set("name")}
          aria-invalid={invalid("name")}
          aria-describedby={describedBy("name")}
        />
        {fieldError("name")}
      </Field>
      {!nameOnly && (
        <>
          <Field data-invalid={invalid("host")}>
            <FieldLabel htmlFor={`${id}-host`}>Host</FieldLabel>
            <Input
              id={`${id}-host`}
              required
              maxLength={253}
              autoComplete="off"
              spellCheck={false}
              value={values.host}
              onChange={set("host")}
              aria-invalid={invalid("host")}
              aria-describedby={describedBy("host", `${id}-host-hint`)}
            />
            <FieldDescription id={`${id}-host-hint`}>A host name or IP address.</FieldDescription>
            {fieldError("host")}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field data-invalid={invalid("port")}>
              <FieldLabel htmlFor={`${id}-port`}>SSH port</FieldLabel>
              <Input
                id={`${id}-port`}
                type="number"
                min={1}
                max={65535}
                required
                value={values.port}
                onChange={set("port")}
                aria-invalid={invalid("port")}
                aria-describedby={describedBy("port")}
              />
              {fieldError("port")}
            </Field>
            <Field data-invalid={invalid("user")}>
              <FieldLabel htmlFor={`${id}-user`}>SSH user</FieldLabel>
              <Input
                id={`${id}-user`}
                required
                maxLength={32}
                autoComplete="off"
                spellCheck={false}
                value={values.user}
                onChange={set("user")}
                aria-invalid={invalid("user")}
                aria-describedby={describedBy("user")}
              />
              {fieldError("user")}
            </Field>
          </div>
        </>
      )}
      {newConnection && (
        <Alert role="status" className="border-status-warning bg-status-warning-surface text-status-warning-text">
          <TriangleAlert aria-hidden />
          <AlertDescription className="text-status-warning-text">
            <p>{NEW_CONNECTION}</p>
            {changes.host !== undefined && <p>{NEW_ADDRESS}</p>}
          </AlertDescription>
        </Alert>
      )}
      {errors && errors.form.length > 0 && (
        <Alert variant="destructive">
          <AlertDescription>{errors.form.join(" ")}</AlertDescription>
        </Alert>
      )}
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />} disabled={pending}>
          Cancel
        </DialogClose>
        <Button type="submit" disabled={!hydrated || !changed || pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
      </DialogFooter>
    </form>
  );
}
