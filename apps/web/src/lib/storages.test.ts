import { expect, test } from "vitest";
import { backupCount, removalRefusal, retentionText, storageOf, storagePlace } from "./storages";

const none = { s3: null, sftp: null, serverFolder: null };

test("where each kind keeps its backups, on one line", () => {
  const s3 = { endpoint: "https://s3.eu-central-1.amazonaws.com", region: "eu-central-1", bucket: "acme", accessKey: "k" };
  expect(storagePlace({ ...none, s3: { ...s3, prefix: "zill" } })).toBe("acme/zill at s3.eu-central-1.amazonaws.com");
  expect(storagePlace({ ...none, s3: { ...s3, endpoint: "http://s3:7070", prefix: "" } })).toBe("acme at s3:7070");

  const sftp = { host: "u1.your-storagebox.de", user: "u1", path: "/backups", auth: "key" as const, hostKeyFingerprint: null };
  expect(storagePlace({ ...none, sftp: { ...sftp, port: 22 } })).toBe("u1@u1.your-storagebox.de:/backups");
  expect(storagePlace({ ...none, sftp: { ...sftp, port: 23, path: "backups" } })).toBe("u1@u1.your-storagebox.de:23:backups");

  expect(
    storagePlace({
      ...none,
      serverFolder: { serverId: "s1", serverName: "build-server", folder: "/srv/zillsh-backups", path: "/backups" },
    }),
  ).toBe("build-server:/srv/zillsh-backups");
});

test("retention and counts in words", () => {
  expect(retentionText({ keepDaily: 7, keepWeekly: 4, keepMonthly: 3 })).toBe("7 daily, 4 weekly, 3 monthly");
  expect([backupCount(0), backupCount(1), backupCount(3)]).toEqual(["0 backups", "1 backup", "3 backups"]);
});

test("an instance's storage: the one it picked, else the default, else none", () => {
  const storages = [
    { id: "a", isDefault: false },
    { id: "b", isDefault: true },
  ];
  expect(storageOf("a", storages)?.id).toBe("a");
  expect(storageOf(null, storages)?.id).toBe("b");
  expect(storageOf(null, [{ id: "a", isDefault: false }])).toBeNull();
  expect(storageOf("gone", storages)).toBeNull();
});

test("a refused removal, in the dialog's words, by its code", () => {
  const api = "the API's words";
  expect(removalRefusal({ code: "picked", instances: [{ id: "i1", name: "shop" }] }, api)).toBe(
    "shop picks it: give it another storage in its Settings first.",
  );
  expect(
    removalRefusal(
      {
        code: "picked",
        instances: [
          { id: "i1", name: "shop" },
          { id: "i2", name: "scratch" },
          { id: "i3", name: "watch" },
        ],
      },
      api,
    ),
  ).toBe("shop, scratch and watch pick it: give them another storage in their Settings first.");
  expect(removalRefusal({ code: "default" }, api)).toBe("It is the default: make another storage the default first.");
  expect(removalRefusal({ code: "has_backups", backups: 2 }, api)).toBe(
    "It holds 2 backups now: remove them with it, or keep the storage.",
  );
  expect(removalRefusal({ code: "busy" }, api)).toBe(api);
  expect(removalRefusal(undefined, api)).toBe(api);
});
