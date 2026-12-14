"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { CopyField } from "@/components/copy-field";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldTitle,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useHydrated } from "@/hooks/use-hydrated";
import { api } from "@/lib/api/client";
import { apiErrorMessage } from "@/lib/api/error-message";
import type { components } from "@/lib/api/schema";
import { fieldErrors } from "@/lib/field-errors";
import type { Storage, StorageKind } from "@/lib/storages";

type NewStorage = components["schemas"]["NewStorageDto"];
type ChangeStorage = components["schemas"]["ChangeStorageDto"];
type SftpChange = components["schemas"]["SftpChangeDto"];

/** A server a folder can go on: the team's ready servers without one. */
export type FolderServer = { id: string; name: string };

const FIELDS = [
  "name",
  "endpoint",
  "region",
  "bucket",
  "prefix",
  "accessKey",
  "secretKey",
  "host",
  "port",
  "user",
  "path",
  "password",
  "serverId",
  "folder",
  "keepDaily",
  "keepWeekly",
  "keepMonthly",
] as const;
type FieldName = (typeof FIELDS)[number];
type Errors = ReturnType<typeof fieldErrors<FieldName>>;

/**
 * Where the API's refusals belong: "s3.endpoint must be a URL" under Endpoint,
 * a taken name under Name, a server that isn't ready or holds a folder already
 * under Server. An S3 storage's refused test write stays over the form.
 */
function guessField(message: string): FieldName | undefined {
  const nested = /^(?:s3|sftp|serverFolder)\.(\w+) /.exec(message)?.[1];
  if (nested && (FIELDS as readonly string[]).includes(nested)) return nested as FieldName;
  if (/storage (named|with that name)/i.test(message)) return "name";
  if (/^(Server|This server)\b/.test(message)) return "serverId";
  return undefined;
}

type Values = Record<Exclude<FieldName, "serverId">, string> & {
  kind: StorageKind;
  auth: "key" | "password";
  serverId: string;
};

/** The form's starting values: the storage's, or a new one's defaults. */
function initialValues(storage: Storage | undefined, servers: FolderServer[]): Values {
  return {
    kind: storage?.kind ?? "s3",
    name: storage?.name ?? "",
    endpoint: storage?.s3?.endpoint ?? "",
    region: storage?.s3?.region ?? "",
    bucket: storage?.s3?.bucket ?? "",
    prefix: storage?.s3?.prefix ?? "",
    accessKey: storage?.s3?.accessKey ?? "",
    secretKey: "",
    host: storage?.sftp?.host ?? "",
    port: String(storage?.sftp?.port ?? 22),
    user: storage?.sftp?.user ?? "",
    path: storage?.sftp?.path ?? "",
    auth: storage?.sftp?.auth ?? "key",
    password: "",
    serverId: storage?.serverFolder?.serverId ?? servers[0]?.id ?? "",
    folder: storage?.serverFolder?.folder ?? "",
    keepDaily: String(storage?.keepDaily ?? 7),
    keepWeekly: String(storage?.keepWeekly ?? 4),
    keepMonthly: String(storage?.keepMonthly ?? 3),
  };
}

/**
 * What a save sends: on Add, the kind's object whole; on Edit, the retention
 * (always), and only what changed besides. An S3 change is sent whole, without
 * the secret key unless one was typed, and the API tests it again; an SFTP
 * password goes back to the key with null. A server folder's folder is sent
 * when it changed, or to set it up again after a failed set-up. Null on Edit
 * when nothing changed.
 */
function storageBody(values: Values, storage?: Storage): NewStorage | ChangeStorage | null {
  const text = (key: Exclude<FieldName, "serverId">) => values[key].trim();
  const retention = {
    keepDaily: Number(values.keepDaily),
    keepWeekly: Number(values.keepWeekly),
    keepMonthly: Number(values.keepMonthly),
  };
  const s3 = {
    endpoint: text("endpoint"),
    region: text("region"),
    bucket: text("bucket"),
    prefix: text("prefix"),
    accessKey: text("accessKey"),
    ...(values.secretKey && { secretKey: values.secretKey }),
  };
  if (!storage) {
    const base = { name: text("name"), kind: values.kind, ...retention };
    if (values.kind === "s3") return { ...base, s3 };
    if (values.kind === "sftp") {
      const sftp = { host: text("host"), port: Number(values.port), user: text("user"), path: text("path") };
      return { ...base, sftp: values.auth === "password" ? { ...sftp, password: values.password } : sftp };
    }
    return { ...base, serverFolder: { serverId: values.serverId, folder: text("folder") } };
  }

  const body: ChangeStorage = { ...retention };
  let changed =
    retention.keepDaily !== storage.keepDaily ||
    retention.keepWeekly !== storage.keepWeekly ||
    retention.keepMonthly !== storage.keepMonthly;
  if (text("name") !== storage.name) {
    body.name = text("name");
    changed = true;
  }
  if (storage.s3) {
    const before = storage.s3;
    if (
      s3.endpoint !== before.endpoint ||
      s3.region !== before.region ||
      s3.bucket !== before.bucket ||
      s3.prefix !== before.prefix ||
      s3.accessKey !== before.accessKey ||
      values.secretKey
    ) {
      body.s3 = s3;
      changed = true;
    }
  }
  if (storage.sftp) {
    const before = storage.sftp;
    const sftp: SftpChange = {};
    if (text("host") !== before.host) sftp.host = text("host");
    if (Number(values.port) !== before.port) sftp.port = Number(values.port);
    if (text("user") !== before.user) sftp.user = text("user");
    if (text("path") !== before.path) sftp.path = text("path");
    if (values.auth === "password" && values.password) sftp.password = values.password;
    if (values.auth === "key" && before.auth === "password") sftp.password = null;
    if (Object.keys(sftp).length > 0) {
      body.sftp = sftp;
      changed = true;
    }
  }
  if (storage.serverFolder && (text("folder") !== storage.serverFolder.folder || storage.status === "failed")) {
    body.serverFolder = { folder: text("folder") };
    changed = true;
  }
  return changed ? body : null;
}

/** What the browser checks before sending: the fields each kind needs. The API checks the rest. */
function missing(values: Values, storage?: Storage): Errors["byField"] {
  const byField: Errors["byField"] = {};
  const need = (field: Exclude<FieldName, "serverId">, message: string) => {
    if (!values[field].trim()) byField[field] = [message];
  };
  need("name", "Give the storage a name.");
  if (values.kind === "s3") {
    need("endpoint", "Enter the storage's endpoint.");
    need("region", "Enter its region.");
    need("bucket", "Enter the bucket.");
    need("accessKey", "Enter the access key.");
    if (!storage) need("secretKey", "Enter the secret key.");
  } else if (values.kind === "sftp") {
    need("host", "Enter the SFTP server's host.");
    need("user", "Enter the user to log in as.");
    need("path", "Enter the folder backups go under.");
    if (values.auth === "password" && storage?.sftp?.auth !== "password") need("password", "Enter the password.");
  } else {
    if (!storage && !values.serverId) byField.serverId = ["Choose a server."];
    need("folder", "Enter the folder.");
  }
  return byField;
}

/**
 * Add storage, or Edit with `storage`: the kind first (on Add only), then its
 * fields, then the scheduled backups to keep. S3 is tested on save, as before;
 * an SFTP storage that logs in with its own key shows the public key to copy
 * right after it is added, with Test connection; a server folder is set up by
 * Zillsh after it is added, which its row follows. Secrets are write-only.
 */
export function StorageDialog({
  teamId,
  storage,
  servers,
  open,
  onOpenChange,
}: {
  teamId: string;
  /** The storage to edit; left out to add one. */
  storage?: Storage;
  /** The servers a new folder can go on. */
  servers: FolderServer[];
  open: boolean;
  onOpenChange(open: boolean): void;
}) {
  const [added, setAdded] = useState<Storage>();

  function close() {
    setAdded(undefined);
    onOpenChange(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next ? onOpenChange(true) : close())}
      // The public key to copy: a click beside the dialog must not lose it.
      disablePointerDismissal={added !== undefined}
    >
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-xl" showCloseButton={false}>
        {added ? (
          <PublicKeyStep teamId={teamId} storage={added} onDone={close} />
        ) : (
          // Mounted only while open: every opening starts from the storage, or from the defaults.
          open && (
            <StorageForm
              key={storage?.id ?? "new"}
              teamId={teamId}
              storage={storage}
              servers={servers}
              onAdded={(created) => (created.sftp?.auth === "key" ? setAdded(created) : close())}
              onSaved={close}
            />
          )
        )}
      </DialogContent>
    </Dialog>
  );
}

/** What a new storage needs next, said in a toast once it is added. */
function addedMessage(storage: Storage): string {
  if (storage.kind === "s3") return `${storage.name} added: Zillsh wrote a test object to it and deleted it again.`;
  if (storage.kind === "sftp") return `${storage.name} added: test its connection, and backups can go to it.`;
  return `${storage.name} added: Zillsh is setting up its folder on ${storage.serverFolder?.serverName ?? "its server"}.`;
}

function StorageForm({
  teamId,
  storage,
  servers,
  onAdded,
  onSaved,
}: {
  teamId: string;
  storage?: Storage;
  servers: FolderServer[];
  onAdded(storage: Storage): void;
  onSaved(): void;
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const id = useId();
  const editing = storage !== undefined;
  const [values, setValues] = useState(() => initialValues(storage, servers));
  const [errors, setErrors] = useState<Errors>();
  const [pending, startTransition] = useTransition();
  const kind = values.kind;
  // Choosing a password is a change even before one is typed: Save then asks for it.
  const changed =
    !editing || storageBody(values, storage) !== null || (storage.sftp !== null && values.auth !== storage.sftp.auth);
  const noServer = !editing && kind === "server_folder" && servers.length === 0;

  const set = (field: keyof Values) => (value: string) => setValues((current) => ({ ...current, [field]: value }));

  function onSubmit(submitted: FormEvent<HTMLFormElement>) {
    submitted.preventDefault();
    const byField = missing(values, storage);
    if (Object.keys(byField).length > 0) {
      setErrors({ byField, form: [] });
      return;
    }
    const body = storageBody(values, storage);
    if (!body) return; // nothing to send: Save stays disabled then
    setErrors(undefined);
    startTransition(async () => {
      try {
        const result = editing
          ? await api.PATCH("/teams/{teamId}/backup-storages/{storageId}", {
              params: { path: { teamId, storageId: storage.id } },
              body: body as ChangeStorage,
            })
          : await api.POST("/teams/{teamId}/backup-storages", {
              params: { path: { teamId } },
              body: body as NewStorage,
            });
        if (!result.response.ok || !result.data) {
          setErrors(fieldErrors(result.error, FIELDS, guessField));
          return;
        }
        if (editing) {
          toast.success(`${result.data.name} saved`);
          onSaved();
        } else {
          toast.success(addedMessage(result.data));
          onAdded(result.data);
        }
        router.refresh();
      } catch {
        setErrors({ byField: {}, form: ["The dashboard cannot be reached. Try again."] });
      }
    });
  }

  const invalid = (field: FieldName) => (errors?.byField[field] ? true : undefined);
  const describedBy = (field: FieldName, hint?: string) =>
    [hint && `${id}-${field}-hint`, errors?.byField[field] && `${id}-${field}-error`].filter(Boolean).join(" ") ||
    undefined;

  /** A text field of the form, with its label, hint and error. */
  const field = (
    name: Exclude<FieldName, "serverId">,
    label: string,
    props: React.ComponentProps<typeof Input> = {},
    hint?: ReactNode,
  ) => (
    <Field data-invalid={invalid(name)}>
      <FieldLabel htmlFor={`${id}-${name}`}>{label}</FieldLabel>
      <Input
        id={`${id}-${name}`}
        autoComplete="off"
        spellCheck={false}
        value={values[name]}
        onChange={(event) => set(name)(event.target.value)}
        aria-invalid={invalid(name)}
        aria-describedby={describedBy(name, hint ? "hint" : undefined)}
        {...props}
      />
      {hint && <FieldDescription id={`${id}-${name}-hint`}>{hint}</FieldDescription>}
      {errors?.byField[name] && <FieldError id={`${id}-${name}-error`}>{errors.byField[name].join(" ")}</FieldError>}
    </Field>
  );

  const option = (group: string, value: string, title: string, description: string) => (
    <FieldLabel htmlFor={`${id}-${group}-${value}`}>
      <Field orientation="horizontal">
        <RadioGroupItem id={`${id}-${group}-${value}`} value={value} />
        <FieldContent>
          <FieldTitle>{title}</FieldTitle>
          <FieldDescription>{description}</FieldDescription>
        </FieldContent>
      </Field>
    </FieldLabel>
  );

  const keptPassword = editing && storage.sftp?.auth === "password";

  return (
    <form method="post" onSubmit={onSubmit} noValidate className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{editing ? `Edit ${storage.name}` : "Add storage"}</DialogTitle>
        <DialogDescription>
          {kind === "s3"
            ? "Amazon S3, or any storage that speaks its API: MinIO, Backblaze B2, Wasabi, Cloudflare R2. Saving checks that Zillsh can write to it."
            : kind === "sftp"
              ? "Any SSH server that takes SFTP, such as a Hetzner Storage Box or a NAS. Each instance's server sends its backups there."
              : editing
                ? `A folder on ${storage.serverFolder?.serverName}, which instances on any server back up to over SFTP.`
                : "A folder on one of the team's servers. Zillsh sets it up with an SFTP-only user, zillsh-backup, that instances on any server back up to."}
        </DialogDescription>
      </DialogHeader>
      {!editing && (
        <RadioGroup
          aria-label="Kind"
          value={kind}
          onValueChange={(value) => {
            setErrors(undefined);
            set("kind")(value as StorageKind);
          }}
        >
          {option("kind", "s3", "S3-compatible", "A bucket on Amazon S3 or any S3-compatible storage.")}
          {option("kind", "sftp", "SFTP", "Any SSH server, such as a Hetzner Storage Box or a NAS.")}
          {option("kind", "server_folder", "A folder on a server", "On one of the team's servers, set up by Zillsh.")}
        </RadioGroup>
      )}
      {field("name", "Name", {
        maxLength: 60,
        placeholder: kind === "s3" ? "Backups" : kind === "sftp" ? "Storage Box" : "Backup folder",
      })}

      {kind === "s3" && (
        <>
          {field("endpoint", "Endpoint", {
            type: "url",
            className: "font-mono",
            placeholder: "https://s3.eu-central-1.amazonaws.com",
          })}
          <div className="grid gap-4 sm:grid-cols-2">
            {field("region", "Region", { placeholder: "eu-central-1" })}
            {field("bucket", "Bucket")}
          </div>
          {field(
            "prefix",
            "Path prefix",
            { placeholder: "zill" },
            "Optional. Backups are stored under it, without slashes at either end.",
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            {field("accessKey", "Access key")}
            {field(
              "secretKey",
              "Secret key",
              {
                type: "password",
                autoComplete: "new-password",
                placeholder: editing ? "Stored" : undefined,
              },
              editing ? "Never shown again. Leave it empty to keep the stored one." : "Never shown again.",
            )}
          </div>
        </>
      )}

      {kind === "sftp" && (
        <>
          <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
            {field(
              "host",
              "Host",
              { placeholder: "u123456.your-storagebox.de" },
              editing ? "A new host or port forgets its host key: test the connection again." : undefined,
            )}
            {field("port", "Port", { type: "number", min: 1, max: 65535 })}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {field("user", "User", { placeholder: "u123456" })}
            {field(
              "path",
              "Path",
              { placeholder: "/backups" },
              "The folder backups go under, as the user sees it: absolute, or from where it logs in.",
            )}
          </div>
          <FieldSet className="gap-3">
            <FieldLegend variant="label">Log in with</FieldLegend>
            <RadioGroup
              aria-label="Log in with"
              value={values.auth}
              onValueChange={(value) => set("auth")(value as Values["auth"])}
            >
              {option(
                "auth",
                "key",
                "Its own key",
                "Zillsh makes a key for this storage. Add its public part to the user's authorized_keys.",
              )}
              {option("auth", "password", "A password", "For servers that take no key.")}
            </RadioGroup>
          </FieldSet>
          {values.auth === "password" &&
            field(
              "password",
              "Password",
              { type: "password", autoComplete: "new-password", placeholder: keptPassword ? "Stored" : undefined },
              keptPassword ? "Never shown again. Leave it empty to keep the stored one." : "Never shown again.",
            )}
          {editing && values.auth === "key" && storage.sftp?.auth === "key" && (
            <StoragePublicKey teamId={teamId} storageId={storage.id} />
          )}
        </>
      )}

      {kind === "server_folder" && (
        <>
          {!editing && (
            <Field data-invalid={invalid("serverId")}>
              <FieldLabel htmlFor={`${id}-serverId`}>Server</FieldLabel>
              <NativeSelect
                id={`${id}-serverId`}
                className="w-full"
                value={values.serverId}
                disabled={noServer}
                onChange={(event) => set("serverId")(event.target.value)}
                aria-invalid={invalid("serverId")}
                aria-describedby={describedBy("serverId", "hint")}
              >
                {servers.map((server) => (
                  <NativeSelectOption key={server.id} value={server.id}>
                    {server.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              <FieldDescription id={`${id}-serverId-hint`}>
                {noServer
                  ? "None of the team's servers can take one: each holds a folder already, or isn't ready."
                  : "The team's ready servers without a backup folder: one per server. Instances on other servers must reach its SSH port."}
              </FieldDescription>
              {errors?.byField.serverId && (
                <FieldError id={`${id}-serverId-error`}>{errors.byField.serverId.join(" ")}</FieldError>
              )}
            </Field>
          )}
          {field(
            "folder",
            "Folder",
            { className: "font-mono", placeholder: "/srv/zillsh-backups" },
            editing && storage.status === "failed"
              ? "Its set-up failed: save to set it up again."
              : "An absolute path, not /. It and every folder above it must be root's and writable by root alone.",
          )}
        </>
      )}

      <FieldSet className="gap-3">
        <FieldLegend variant="label">Scheduled backups to keep</FieldLegend>
        <FieldDescription>
          The newest scheduled backup of each of the last days, weeks and months. Backups made by hand are never deleted.
        </FieldDescription>
        <div className="grid grid-cols-3 gap-4">
          {field("keepDaily", "Daily", { type: "number", min: 0, max: 365 })}
          {field("keepWeekly", "Weekly", { type: "number", min: 0, max: 104 })}
          {field("keepMonthly", "Monthly", { type: "number", min: 0, max: 120 })}
        </div>
      </FieldSet>

      {errors && errors.form.length > 0 && (
        <Alert variant="destructive">
          <AlertTitle>{editing ? "Not saved" : "Not added"}</AlertTitle>
          <AlertDescription>{errors.form.join(" ")}</AlertDescription>
        </Alert>
      )}
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />} disabled={pending}>
          Cancel
        </DialogClose>
        <Button type="submit" disabled={!hydrated || pending || !changed || noServer}>
          {pending ? (editing ? "Saving…" : "Adding…") : editing ? "Save" : "Add storage"}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** A storage's own public key, read when shown, to copy into the SFTP account's authorized_keys. */
function StoragePublicKey({ teamId, storageId }: { teamId: string; storageId: string }) {
  const [key, setKey] = useState<string>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    let stopped = false;
    api
      .GET("/teams/{teamId}/backup-storages/{storageId}/public-key", { params: { path: { teamId, storageId } } })
      .then(({ data, error }) => !stopped && (data ? setKey(data.publicKey) : setError(apiErrorMessage(error))))
      .catch(() => !stopped && setError("The dashboard cannot be reached. Try again."));
    return () => {
      stopped = true;
    };
  }, [teamId, storageId]);

  if (error) return <p role="alert" className="text-destructive">{error}</p>;
  if (!key) return <p role="status" className="text-muted-foreground">Getting its public key…</p>;
  return <CopyField label="Public key" value={key} />;
}

/**
 * Right after an SFTP storage that logs in with its own key is added: its public
 * key to copy, and Test connection, whose first success records the server's
 * host key and makes the storage ready.
 */
function PublicKeyStep({ teamId, storage, onDone }: { teamId: string; storage: Storage; onDone(): void }) {
  const router = useRouter();
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string }>();
  const sftp = storage.sftp!;

  async function test() {
    setTesting(true);
    setResult(undefined);
    try {
      const { data, error } = await api.POST("/teams/{teamId}/backup-storages/{storageId}/test", {
        params: { path: { teamId, storageId: storage.id } },
      });
      if (!data) setResult({ ok: false, text: apiErrorMessage(error) });
      else if (data.ok) {
        const fingerprint = data.storage.sftp?.hostKeyFingerprint;
        setResult({
          ok: true,
          text: `Connected. ${storage.name} is ready${fingerprint ? `; its host key, ${fingerprint}, is recorded` : ""}.`,
        });
      } else setResult({ ok: false, text: data.error ?? "The test failed." });
      router.refresh();
    } catch {
      setResult({ ok: false, text: "The dashboard cannot be reached. Try again." });
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="grid gap-4">
      <DialogHeader>
        <DialogTitle>Add the key of {storage.name} to {sftp.host}</DialogTitle>
        <DialogDescription>
          Add this line to the authorized_keys of {sftp.user} on {sftp.host}, then test the connection: its first
          success records the server&apos;s host key, and backups can go to {storage.name}.
        </DialogDescription>
      </DialogHeader>
      <StoragePublicKey teamId={teamId} storageId={storage.id} />
      {result && (
        <p role="status" className={result.ok ? "text-status-good-text" : "text-destructive"}>
          {result.text}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" disabled={testing} onClick={test}>
          {testing ? "Testing…" : "Test connection"}
        </Button>
        <Button type="button" onClick={onDone}>
          Done
        </Button>
      </DialogFooter>
    </div>
  );
}
