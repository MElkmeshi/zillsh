import type { components } from "@/lib/api/schema";
import { formatMoment } from "@/lib/format";

type Backup = components["schemas"]["BackupDto"];

/**
 * A backup's contents (decision 0015), as Back up now offers them and every list
 * marks them: Odoo's database manager's two formats, "zip (includes filestore)"
 * and "pg_dump custom format (without filestore)".
 */
export const contentsWords = { full: "With filestore", database: "Database only" } as const;

/** "With filestore" or "Database only". */
export function contentsOf(backup: Pick<Backup, "filestore">): string {
  return backup.filestore ? contentsWords.full : contentsWords.database;
}

/** A backup in New instance's picker: its time, then its Odoo version and contents when it says them. */
export type BackupChoice = { id: string; label: string; filestore: boolean };

/** A group of the picker: one instance's backups, newest first. */
export type BackupGroup = { key: string; label: string; backups: BackupChoice[] };

/**
 * The team's backups for New instance's picker, grouped by instance (a removed
 * one's by its name, marked removed), the group with the newest backup first and
 * each group newest first, as the API lists them. Only successful ones start an
 * instance; the caller asks for those.
 */
export function backupGroups(backups: Backup[]): BackupGroup[] {
  const groups = new Map<string, BackupGroup>();
  const newestFirst = [...backups].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  for (const backup of newestFirst) {
    const key = backup.instanceId ?? `removed:${backup.name}`;
    let group = groups.get(key);
    if (!group) {
      group = { key, label: backup.instanceId ? backup.name : `${backup.name} (removed)`, backups: [] };
      groups.set(key, group);
    }
    const details = [backup.odooVersion && `Odoo ${backup.odooVersion}`, !backup.filestore && "database only"];
    const more = details.filter(Boolean).join(", ");
    group.backups.push({
      id: backup.id,
      label: more ? `${formatMoment(backup.createdAt)} — ${more}` : formatMoment(backup.createdAt),
      filestore: backup.filestore,
    });
  }
  return [...groups.values()];
}
