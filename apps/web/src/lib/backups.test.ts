// @vitest-environment node
import { expect, test } from "vitest";
import type { components } from "@/lib/api/schema";
import { backupGroups, contentsOf } from "./backups";

type Backup = components["schemas"]["BackupDto"];

const backup = (fields: Partial<Backup>): Backup => ({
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
  runId: "r1",
  databaseBytes: 1024,
  filestoreBytes: 2048,
  createdAt: "2026-12-20T10:00:00Z",
  ...fields,
});

test("a backup's contents in Back up now's words", () => {
  expect(contentsOf(backup({}))).toBe("With filestore");
  expect(contentsOf(backup({ filestore: false }))).toBe("Database only");
});

test("the picker's groups: by instance, a removed one by its name and marked, the newest group first, each newest first", () => {
  const groups = backupGroups([
    backup({ id: "b1", createdAt: "2026-12-20T10:00:00Z" }),
    backup({ id: "b0", instanceId: null, name: "old-shop", odooVersion: null, createdAt: "2026-12-01T10:00:00Z" }),
    backup({ id: "b3", instanceId: "p9q8r7s6", name: "crm", odooVersion: "18.0", createdAt: "2026-12-19T10:00:00Z" }),
    backup({ id: "b2", filestore: false, filestoreBytes: null, createdAt: "2026-12-21T10:00:00Z" }),
  ]);
  expect(groups).toEqual([
    {
      key: "k3x9m2pa",
      label: "shop",
      backups: [
        { id: "b2", label: "Dec 21, 2026, 10:00 AM UTC — Odoo 17.0, database only", filestore: false },
        { id: "b1", label: "Dec 20, 2026, 10:00 AM UTC — Odoo 17.0", filestore: true },
      ],
    },
    { key: "p9q8r7s6", label: "crm", backups: [{ id: "b3", label: "Dec 19, 2026, 10:00 AM UTC — Odoo 18.0", filestore: true }] },
    // An old backup that recorded no version says only its time.
    { key: "removed:old-shop", label: "old-shop (removed)", backups: [{ id: "b0", label: "Dec 1, 2026, 10:00 AM UTC", filestore: true }] },
  ]);
});
