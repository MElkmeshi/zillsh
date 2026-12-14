import type { components } from "@/lib/api/schema";

// A team's backup storages (decision 0011) as the dashboard words them.

export type Storage = components["schemas"]["StorageDto"];
export type StorageKind = Storage["kind"];
type Conflict = components["schemas"]["StorageConflictDto"];

/** Each kind, as the list names it. */
export const KIND_LABELS: Record<StorageKind, string> = {
  s3: "S3",
  sftp: "SFTP",
  server_folder: "Server folder",
};

/** "1 backup", "3 backups". */
export const backupCount = (count: number) => `${count} ${count === 1 ? "backup" : "backups"}`;

/** "shop", "shop and scratch", "a, b and c". */
function names(list: string[]) {
  return list.length < 2 ? (list[0] ?? "") : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
}

/**
 * Where a storage keeps its backups, on one line: "zill-backups/zill at
 * s3.eu-central-1.amazonaws.com", "u1@box.example.com:/backups" (with its port
 * when not 22), "build-server:/srv/zillsh-backups".
 */
export function storagePlace(storage: Pick<Storage, "s3" | "sftp" | "serverFolder">): string {
  if (storage.s3) {
    const { bucket, prefix, endpoint } = storage.s3;
    let host = endpoint;
    try {
      host = new URL(endpoint).host;
    } catch {
      // not a URL: shown as it is
    }
    return `${bucket}${prefix ? `/${prefix}` : ""} at ${host}`;
  }
  if (storage.sftp) {
    const { user, host, port, path } = storage.sftp;
    return `${user}@${host}${port === 22 ? "" : `:${port}`}:${path}`;
  }
  if (storage.serverFolder) return `${storage.serverFolder.serverName}:${storage.serverFolder.folder}`;
  return "";
}

/** The scheduled backups a storage keeps: "7 daily, 4 weekly, 3 monthly". */
export function retentionText(storage: Pick<Storage, "keepDaily" | "keepWeekly" | "keepMonthly">): string {
  return `${storage.keepDaily} daily, ${storage.keepWeekly} weekly, ${storage.keepMonthly} monthly`;
}

/** The storage an instance backs up to: the one it picked, else the team's default; null when there is none. */
export function storageOf<S extends Pick<Storage, "id" | "isDefault">>(picked: string | null, storages: S[]): S | null {
  return storages.find((storage) => (picked ? storage.id === picked : storage.isDefault)) ?? null;
}

/** Where a final backup before a removal goes: its storage's name, and whether it takes backups now; null for none. */
export type FinalBackupStorage = { name: string; ready: boolean } | null;

/** The FinalBackupStorage of an instance that picked `picked` (null: it follows the default). */
export function finalBackupStorage(picked: string | null, storages: Storage[]): FinalBackupStorage {
  const storage = storageOf(picked, storages);
  return storage && { name: storage.name, ready: storage.status === "ready" };
}

/**
 * Why the API refused to remove a storage (its 409's `code`, decision 0011,
 * point 9), in the removal dialog's words; `fallback`, the API's message, for
 * `busy` and anything else.
 */
export function removalRefusal(conflict: Partial<Conflict> | undefined, fallback: string): string {
  switch (conflict?.code) {
    case "picked": {
      const picking = (conflict.instances ?? []).flatMap((instance) => (instance.name ? [instance.name] : []));
      if (picking.length === 0) return fallback;
      const one = picking.length === 1;
      return `${names(picking)} ${one ? "picks" : "pick"} it: give ${one ? "it" : "them"} another storage in ${one ? "its" : "their"} Settings first.`;
    }
    case "default":
      return "It is the default: make another storage the default first.";
    case "has_backups": {
      const count = conflict.backups ?? 0;
      return `It holds ${backupCount(count)} now: remove ${count === 1 ? "it" : "them"} with it, or keep the storage.`;
    }
    default:
      return fallback;
  }
}
