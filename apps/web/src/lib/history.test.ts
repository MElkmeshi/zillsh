// @vitest-environment node
import { expect, test } from "vitest";
import type { components } from "@/lib/api/schema";
import { historyRows } from "./history";

type Item = components["schemas"]["HistoryItemDto"];
type Backup = components["schemas"]["BackupDto"];

const now = Date.parse("2026-12-19T12:00:00Z");
const instance = { id: "k3x9m2pa", serverId: "s1", serverName: "web-1" };
const context = { teamId: "t1", instance, now };

const item = (fields: Partial<Item>): Item => ({
  kind: "update",
  id: "i1",
  runId: "r1",
  serverId: "s1",
  status: "success",
  createdAt: "2026-12-19T10:00:00Z",
  startedAt: "2026-12-19T10:00:05Z",
  finishedAt: "2026-12-19T10:01:15Z",
  actor: null,
  update: null,
  backup: null,
  restoredBackup: null,
  ...fields,
});

const backup = (fields: Partial<Backup> = {}): Backup => ({
  id: "b1",
  instanceId: "k3x9m2pa",
  name: "shop",
  hostname: "shop.zill.test",
  storageId: "st1",
  storageName: "Backups",
  kind: "manual",
  filestore: true,
  odooVersion: "17.0",
  status: "success",
  runId: "r2",
  databaseBytes: 1024,
  filestoreBytes: 2048,
  createdAt: "2026-12-08T10:00:00Z",
  ...fields,
});

const update = item({
  kind: "update",
  id: "u1",
  update: {
    id: "u1",
    instanceId: "k3x9m2pa",
    trigger: "push",
    upgrade: "none",
    database: "keep",
    copyFromId: null,
    backupId: null,
    repositories: [{ id: "r1", name: "acme/addons", branch: "main", commit: "a1b2c3d4e5f6", commitMessage: "Add the sale report" }],
    duplicates: [],
    skippedUpgrades: [],
    status: "success",
    runId: "r1",
    createdAt: "2026-12-19T10:00:00Z",
    startedAt: "2026-12-19T10:00:05Z",
    finishedAt: "2026-12-19T10:01:15Z",
    currentStep: null,
  },
});

test("an update: its trigger and commit, and its own page, which keeps its address", () => {
  expect(historyRows([update], context)).toEqual([
    {
      kind: "update",
      id: "u1",
      status: "success",
      when: "2 h ago",
      moment: "Dec 19, 2026, 10:00 AM UTC",
      took: "1m 10s",
      detail: { text: "Push", commit: "a1b2c3d", more: "Add the sale report" },
      href: "/teams/t1/instances/k3x9m2pa/updates/u1",
    },
  ]);
});

test("a backup: its kind and storage, and its run's log, on the instance's server", () => {
  const [row] = historyRows(
    [item({ kind: "backup", id: "b1", runId: "r2", status: "running", finishedAt: null, backup: backup({ kind: "scheduled" }) })],
    context,
  );
  expect(row).toEqual({
    kind: "backup",
    id: "b1",
    status: "running",
    when: "2 h ago",
    moment: "Dec 19, 2026, 10:00 AM UTC",
    took: null,
    detail: { text: "Scheduled backup to Backups" },
    run: { serverId: "s1", runId: "r2", description: "Scheduled backup to Backups, run on web-1." },
  });
  // A backup whose run is gone opens nothing.
  expect(historyRows([item({ kind: "backup", runId: null, serverId: null, backup: backup() })], context)[0].run).toBeUndefined();
});

test("a restore names its backup, another instance's by name, and says so when it was deleted", () => {
  const [own, other, gone] = historyRows(
    [
      item({ kind: "restore", id: "x1", runId: "r3", restoredBackup: backup() }),
      item({ kind: "restore", id: "x2", runId: "r4", restoredBackup: backup({ instanceId: "p9q8r7s6", name: "prod" }) }),
      item({ kind: "restore", id: "x3", runId: "r5", restoredBackup: null }),
    ],
    context,
  );
  expect(own.detail).toEqual({ text: "From the backup of Dec 8, 2026, 10:00 AM UTC, in Backups" });
  expect(own.run).toEqual({
    serverId: "s1",
    runId: "r3",
    description: "Restore of the backup of Dec 8, 2026, 10:00 AM UTC, in Backups, run on web-1.",
  });
  expect(own.href).toBeUndefined();
  expect(other.detail.text).toBe("From prod's backup of Dec 8, 2026, 10:00 AM UTC, in Backups");
  // Not a blank: the restore outlives its backup.
  expect(gone.detail.text).toBe("Its backup has been deleted since");
  expect(gone.run?.description).toBe("Restore of a backup deleted since, run on web-1.");
});

test("a database-only backup, and a restore of one, say so after their words (decision 0015)", () => {
  const [made, restored] = historyRows(
    [
      item({ kind: "backup", id: "b2", runId: "r6", backup: backup({ id: "b2", filestore: false, filestoreBytes: null }) }),
      item({ kind: "restore", id: "x4", runId: "r7", restoredBackup: backup({ id: "b2", filestore: false, filestoreBytes: null }) }),
    ],
    context,
  );
  expect(made.detail).toEqual({ text: "Manual backup to Backups", more: "Database only" });
  expect(made.run?.description).toBe("Manual backup to Backups, database only, run on web-1.");
  expect(restored.detail).toEqual({ text: "From the backup of Dec 8, 2026, 10:00 AM UTC, in Backups", more: "Database only" });
});
