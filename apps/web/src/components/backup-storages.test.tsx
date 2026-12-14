import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { Storage } from "@/lib/storages";
import { BackupStorages } from "./backup-storages";

const { get, post, patch, del, refresh, toast } = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  del: vi.fn(),
  refresh: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("@/lib/api/client", () => ({ api: { GET: get, POST: post, PATCH: patch, DELETE: del } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("sonner", () => ({ toast }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const base = {
  isDefault: false,
  status: "ready" as Storage["status"],
  runId: null,
  s3: null,
  sftp: null,
  serverFolder: null,
  keepDaily: 7,
  keepWeekly: 4,
  keepMonthly: 3,
  backups: 0,
  createdAt: "2026-12-14T09:00:00Z",
};
const backups: Storage = {
  ...base,
  id: "st1",
  name: "Backups",
  kind: "s3",
  isDefault: true,
  backups: 12,
  s3: { endpoint: "http://s3:7070", region: "us-east-1", bucket: "zill-backups", prefix: "zill", accessKey: "zill-dev" },
};
const box: Storage = {
  ...base,
  id: "st2",
  name: "Box",
  kind: "sftp",
  status: "untested",
  sftp: { host: "u1.your-storagebox.de", port: 23, user: "u1", path: "backups", auth: "key", hostKeyFingerprint: null },
};
const folder: Storage = {
  ...base,
  id: "st3",
  name: "Folder",
  kind: "server_folder",
  status: "setting_up",
  runId: "r1",
  keepDaily: 14,
  backups: 1,
  serverFolder: { serverId: "s1", serverName: "build-server", folder: "/srv/zillsh-backups", path: null },
};
const servers = [
  { id: "s1", name: "build-server" },
  { id: "s2", name: "web-1" },
];

function renderList(storages: Storage[], manage = true) {
  render(<BackupStorages teamId="t1" manage={manage} storages={storages} servers={servers} />);
}

const rows = () => within(screen.getByRole("table")).getAllByRole("row").slice(1);

async function openRowMenu(name: string) {
  await act(async () => fireEvent.click(screen.getByRole("button", { name: `Actions for ${name}` })));
  return Array.from(screen.getByRole("menu").querySelectorAll('[role="menuitem"], [role="separator"]')).map(
    (node) => (node.getAttribute("role") === "separator" ? "---" : (node.getAttribute("aria-label") ?? node.textContent)),
  );
}

test("a row per storage: its name with the default marked, kind, where, what it keeps, its backups and status", () => {
  renderList([backups, box, folder]);
  const headers = within(screen.getByRole("table")).getAllByRole("columnheader").map((header) => header.textContent);
  expect(headers).toEqual(["Storage", "Kind", "Where", "Keeps", "Backups", "Status", "Actions"]);
  const [first, second, third] = rows();
  const cells = (row: HTMLElement) => within(row).getAllByRole("cell").map((cell) => cell.textContent);

  expect(cells(first).slice(0, 6)).toEqual([
    "BackupsDefault",
    "S3",
    "zill-backups/zill at s3:7070",
    "7 daily, 4 weekly, 3 monthly",
    "12",
    "ReadyTest connection",
  ]);
  expect(cells(second).slice(0, 3)).toEqual(["Box", "SFTP", "u1@u1.your-storagebox.de:23:backups"]);
  expect(cells(second)[5]).toContain("Untested");
  expect(cells(third).slice(0, 4)).toEqual([
    "Folder",
    "Server folder",
    "build-server:/srv/zillsh-backups",
    "14 daily, 4 weekly, 3 monthly",
  ]);
  expect(cells(third)[5]).toContain("Setting up");
  // Its set-up runs: Test connection waits for it.
  expect(within(third).getByRole("button", { name: "Test connection to Folder" })).toHaveProperty("disabled", true);
  expect(screen.getByRole("heading", { name: "Backup storages" }).parentElement!.textContent).toContain("3");
});

test("with no storage, says instances can't be backed up, and offers Add storage, which opens the dialog", async () => {
  renderList([]);
  const list = document.querySelector('[data-list="secondary"]')!;
  expect(list.textContent).toContain("No backup storage yet: instances can't be backed up.");
  expect(screen.getAllByRole("button", { name: "Add storage" })).toHaveLength(1);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Add storage" })));
  expect(screen.getByRole("dialog", { name: "Add storage" })).toBeDefined();
});

test("a new folder is offered only the servers without one", async () => {
  renderList([backups, { ...folder, status: "ready" }]);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Add storage" })));
  const dialog = screen.getByRole("dialog", { name: "Add storage" });
  await act(async () => fireEvent.click(within(dialog).getByRole("radio", { name: /^A folder on a server/ })));
  const server = within(dialog).getByRole("combobox", { name: "Server" }) as HTMLSelectElement;
  expect(Array.from(server.options).map((option) => option.textContent)).toEqual(["web-1"]);
});

test("Test connection: the toast says how it went, and the row's status is read again", async () => {
  renderList([backups, box]);
  post.mockResolvedValueOnce({
    data: { ok: false, error: "the login failed: it refused u1 with this key", storage: box },
    response: { ok: true, status: 200 },
  });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Test connection to Box" })));
  expect(post).toHaveBeenCalledWith("/teams/{teamId}/backup-storages/{storageId}/test", {
    params: { path: { teamId: "t1", storageId: "st2" } },
  });
  expect(toast.error).toHaveBeenCalledWith("Box: the login failed: it refused u1 with this key");
  expect(refresh).toHaveBeenCalledTimes(1);

  post.mockResolvedValueOnce({ data: { ok: true, error: null, storage: backups }, response: { ok: true, status: 200 } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Test connection to Backups" })));
  expect(toast.success).toHaveBeenCalledWith("Backups: Zillsh wrote to it and cleaned up after itself");
});

test("a row's menu: Make default (not on the default), Edit, a folder's Set-up log, then Remove in red", async () => {
  renderList([backups, box, folder]);
  expect(await openRowMenu("Box")).toEqual(["Make default", "Edit…", "---", "Remove…"]);
  await act(async () => fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" }));
  cleanup();
  renderList([backups, box, folder]);
  expect(await openRowMenu("Folder")).toEqual(["Make default", "Edit…", "Set-up log", "---", "Remove…"]);
  cleanup();

  // The default can't go while others exist: the menu says why.
  renderList([backups, box]);
  expect(await openRowMenu("Backups")).toEqual(["Edit…", "---", "Remove…"]);
  const remove = screen.getByRole("menuitem", { name: "Remove…" });
  expect(remove.hasAttribute("data-disabled")).toBe(true);
  expect(remove.textContent).toContain("Make another storage the default first");
  cleanup();

  // The last one can.
  renderList([backups]);
  await openRowMenu("Backups");
  expect(screen.getByRole("menuitem", { name: "Remove…" }).hasAttribute("data-disabled")).toBe(false);
});

test("Make default moves the default, with the retention as it is", async () => {
  patch.mockResolvedValue({ data: { ...box, isDefault: true }, response: { ok: true, status: 200 } });
  renderList([backups, box]);
  await openRowMenu("Box");
  await act(async () => fireEvent.click(screen.getByRole("menuitem", { name: "Make default" })));
  expect(patch).toHaveBeenCalledWith("/teams/{teamId}/backup-storages/{storageId}", {
    params: { path: { teamId: "t1", storageId: "st2" } },
    body: { isDefault: true, keepDaily: 7, keepWeekly: 4, keepMonthly: 3 },
  });
  expect(toast.success).toHaveBeenCalledWith(
    "Box is the default: instances that follow the default back up to it.",
  );
  expect(refresh).toHaveBeenCalled();
});

test("Edit opens the dialog on the storage", async () => {
  renderList([backups, box]);
  await openRowMenu("Backups");
  await act(async () => fireEvent.click(screen.getByRole("menuitem", { name: "Edit…" })));
  const dialog = screen.getByRole("dialog", { name: "Edit Backups" });
  expect((within(dialog).getByRole("textbox", { name: "Bucket" }) as HTMLInputElement).value).toBe("zill-backups");
});

test("Remove: a storage without backups goes at once", async () => {
  del.mockResolvedValue({ data: { runId: null }, response: { ok: true, status: 200 } });
  renderList([backups, box]);
  await openRowMenu("Box");
  await act(async () => fireEvent.click(screen.getByRole("menuitem", { name: "Remove…" })));
  const dialog = screen.getByRole("alertdialog", { name: "Remove Box?" });
  expect(within(dialog).queryByRole("checkbox")).toBeNull();
  await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Remove storage" })));
  expect(del).toHaveBeenCalledWith("/teams/{teamId}/backup-storages/{storageId}", {
    params: { path: { teamId: "t1", storageId: "st2" } },
    body: { deleteBackups: false },
  });
  expect(toast.success).toHaveBeenCalledWith("Box removed.");
  expect(refresh).toHaveBeenCalled();
});

test("Remove: one that holds backups needs 'Delete its N backups too'; the API's refusals show in the dialog", async () => {
  const ready = { ...folder, status: "ready" as const };
  renderList([backups, ready]);
  await openRowMenu("Folder");
  await act(async () => fireEvent.click(screen.getByRole("menuitem", { name: "Remove…" })));
  const dialog = screen.getByRole("alertdialog", { name: "Remove Folder?" });
  expect(dialog.textContent).toContain("Zillsh takes its SFTP user off build-server.");
  const remove = within(dialog).getByRole("button", { name: "Remove storage" });
  expect(remove).toHaveProperty("disabled", true);
  const tick = within(dialog).getByRole("checkbox", { name: "Delete its 1 backup too" });
  await act(async () => fireEvent.click(tick));
  expect(remove).toHaveProperty("disabled", false);

  // Instances pick it: named, with what to do.
  del.mockResolvedValueOnce({
    error: { statusCode: 409, message: "shop picks Folder: give it another storage first", code: "picked", instances: [{ id: "i1", name: "shop" }] },
    response: { ok: false, status: 409 },
  });
  await act(async () => fireEvent.click(remove));
  expect(within(dialog).getByRole("alert").textContent).toBe(
    "shop picks it: give it another storage in its Settings first.",
  );

  // More backups than the list knew: the box counts them and must be ticked again.
  del.mockResolvedValueOnce({
    error: { statusCode: 409, message: "Folder holds 3 backups", code: "has_backups", backups: 3 },
    response: { ok: false, status: 409 },
  });
  await act(async () => fireEvent.click(remove));
  expect(within(dialog).getByRole("alert").textContent).toBe(
    "It holds 3 backups now: remove them with it, or keep the storage.",
  );
  const again = within(dialog).getByRole("checkbox", { name: "Delete its 3 backups too" });
  expect(again.getAttribute("aria-checked")).toBe("false");
  expect(remove).toHaveProperty("disabled", true);
  await act(async () => fireEvent.click(again));

  del.mockResolvedValueOnce({ data: { runId: "r2" }, response: { ok: true, status: 200 } });
  await act(async () => fireEvent.click(remove));
  expect(del).toHaveBeenLastCalledWith("/teams/{teamId}/backup-storages/{storageId}", {
    params: { path: { teamId: "t1", storageId: "st3" } },
    body: { deleteBackups: true },
  });
  expect(toast.success).toHaveBeenCalledWith("Folder is being removed from build-server.");
});

test("a server folder's Set-up log follows its run", async () => {
  get.mockResolvedValue({
    data: { log: "TASK [backup_folder : sshd -t]\n", logLength: 31, status: "running" },
    response: { ok: true, status: 200 },
  });
  renderList([backups, folder]);
  await openRowMenu("Folder");
  await act(async () => fireEvent.click(screen.getByRole("menuitem", { name: "Set-up log" })));
  const dialog = screen.getByRole("dialog", { name: "Set-up log of Folder" });
  expect(await within(dialog).findByText(/sshd -t/)).toBeDefined();
  expect(get).toHaveBeenCalledWith("/teams/{teamId}/servers/{serverId}/runs/{runId}", {
    params: { path: { teamId: "t1", serverId: "s1", runId: "r1" }, query: { logOffset: 0 } },
  });
});

test("developers see the list without Add storage, Test connection or a row menu", () => {
  renderList([backups, box], false);
  expect(rows()).toHaveLength(2);
  expect(screen.queryByRole("button", { name: "Add storage" })).toBeNull();
  expect(screen.queryByRole("button", { name: /^Test connection/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /^Actions for/ })).toBeNull();
  expect(screen.getByText(/Only owners and admins change them/)).toBeDefined();
});
