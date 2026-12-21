import type { components } from "@/lib/api/schema";
import { contentsWords } from "@/lib/backups";
import { duration, formatMoment, timeAgo } from "@/lib/format";
import { commitOf, triggerWords } from "@/lib/update";

type Item = components["schemas"]["HistoryItemDto"];
export type HistoryKind = Item["kind"];
export type HistoryStatus = Item["status"];

/**
 * An instance's History (T-122): each kind's word on its row, and in the Kind
 * filter. "Update" keeps meaning a pull-and-restart.
 */
export const kindWords: Record<HistoryKind, { one: string; many: string }> = {
  update: { one: "Update", many: "Updates" },
  backup: { one: "Backup", many: "Backups" },
  restore: { one: "Restore", many: "Restores" },
};

/** An update, backup or restore as its row shows it, its words formatted by the server. */
export type HistoryRow = {
  kind: HistoryKind;
  id: string;
  status: HistoryStatus;
  /** When it was queued: "2 h ago", and exactly, for its tooltip and its log's title. */
  when: string;
  moment: string;
  /**
   * What it did: an update's trigger, then its short commit and message (`commit`
   * and `more`); a backup's kind and storage, and "Database only" in `more` for one
   * without its filestore; a restore's backup.
   */
  detail: { text: string; commit?: string; more?: string };
  took: string | null;
  /** An update's own page. */
  href?: string;
  /** A backup's or a restore's run, whose log its row opens; none for a backup whose run is gone. */
  run?: { serverId: string; runId: string; description: string };
};

/**
 * The API's history items as rows, for the History tab's server component: an
 * update links to its page, which keeps its address under …/updates/; a backup
 * or a restore opens its run's log, described with the instance's server. A
 * restore whose backup was deleted since says so.
 */
export function historyRows(
  items: Item[],
  context: { teamId: string; instance: { id: string; serverId: string; serverName: string }; now: number },
): HistoryRow[] {
  const { teamId, instance, now } = context;
  return items.map((item) => {
    const row = {
      kind: item.kind,
      id: item.id,
      status: item.status,
      when: timeAgo(item.createdAt, now),
      moment: formatMoment(item.createdAt),
      took: item.startedAt && item.finishedAt ? duration(item.startedAt, item.finishedAt) : null,
    };
    if (item.kind === "update" && item.update) {
      const { commit, text } = commitOf(item.update);
      return {
        ...row,
        detail: { text: triggerWords[item.update.trigger], commit, more: text },
        href: `/teams/${teamId}/instances/${instance.id}/updates/${item.id}`,
      };
    }
    const ranOn = item.serverId === instance.serverId ? `, run on ${instance.serverName}` : "";
    const run = (description: string) =>
      item.runId && item.serverId ? { serverId: item.serverId, runId: item.runId, description } : undefined;
    if (item.kind === "backup" && item.backup) {
      const text = `${item.backup.kind === "manual" ? "Manual" : "Scheduled"} backup to ${item.backup.storageName}`;
      // A database-only one says so, after its storage (decision 0015).
      if (!item.backup.filestore) {
        return { ...row, detail: { text, more: contentsWords.database }, run: run(`${text}, database only${ranOn}.`) };
      }
      return { ...row, detail: { text }, run: run(`${text}${ranOn}.`) };
    }
    // A restore. Another instance's backup, restored into this one, says whose.
    const backup = item.restoredBackup;
    const from =
      backup &&
      `${backup.instanceId === instance.id ? "the backup" : `${backup.name}'s backup`} of ${formatMoment(backup.createdAt)}, in ${backup.storageName}`;
    return {
      ...row,
      detail: {
        text: from ? `From ${from}` : "Its backup has been deleted since",
        // Its database alone: the instance kept its own filestore.
        more: backup?.filestore === false ? contentsWords.database : undefined,
      },
      run: run(`Restore of ${from ?? "a backup deleted since"}${ranOn}.`),
    };
  });
}
