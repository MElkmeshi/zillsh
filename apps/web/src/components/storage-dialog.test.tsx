import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { Storage } from "@/lib/storages";
import { StorageDialog } from "./storage-dialog";

const { get, post, patch, refresh, toast } = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  refresh: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("@/lib/api/client", () => ({ api: { GET: get, POST: post, PATCH: patch } }));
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
const s3: Storage = {
  ...base,
  id: "st1",
  name: "Backups",
  kind: "s3",
  isDefault: true,
  s3: { endpoint: "http://s3:7070", region: "us-east-1", bucket: "zill-backups", prefix: "", accessKey: "zill-dev" },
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
  status: "failed",
  runId: "r1",
  serverFolder: { serverId: "s1", serverName: "build-server", folder: "/srv/zillsh-backups", path: null },
};
const servers = [
  { id: "s1", name: "build-server" },
  { id: "s2", name: "web-1" },
];

function renderDialog(storage?: Storage, folderServers = servers) {
  const onOpenChange = vi.fn();
  render(<StorageDialog teamId="t1" storage={storage} servers={folderServers} open onOpenChange={onOpenChange} />);
  return { dialog: screen.getByRole("dialog"), onOpenChange };
}

const textbox = (dialog: HTMLElement, name: string) => within(dialog).getByRole("textbox", { name }) as HTMLInputElement;
const number = (dialog: HTMLElement, name: string) => within(dialog).getByRole("spinbutton", { name }) as HTMLInputElement;
const secret = (dialog: HTMLElement, name: string) => within(dialog).getByLabelText(name) as HTMLInputElement;
const button = (dialog: HTMLElement, name: string) => within(dialog).getByRole("button", { name }) as HTMLButtonElement;
const fill = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
const errorOf = (input: HTMLElement) =>
  (input.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id))
    .find((node) => node?.getAttribute("data-slot") === "field-error")?.textContent;

test("Add: the kind first, S3 chosen, then its fields and the backups to keep, 7, 4 and 3", () => {
  const { dialog } = renderDialog();
  expect(within(dialog).getByRole("heading", { name: "Add storage" })).toBeDefined();
  const kinds = within(dialog).getAllByRole("radio");
  expect(kinds.map((radio) => radio.getAttribute("aria-checked"))).toEqual(["true", "false", "false"]);
  expect(within(dialog).getByRole("radio", { name: /^S3-compatible/ })).toBe(kinds[0]);
  expect(within(dialog).getByRole("radio", { name: /^SFTP/ })).toBe(kinds[1]);
  expect(within(dialog).getByRole("radio", { name: /^A folder on a server/ })).toBe(kinds[2]);
  for (const name of ["Name", "Endpoint", "Region", "Bucket", "Path prefix", "Access key"]) {
    expect(textbox(dialog, name).value).toBe("");
  }
  expect(secret(dialog, "Secret key").getAttribute("type")).toBe("password");
  expect([number(dialog, "Daily"), number(dialog, "Weekly"), number(dialog, "Monthly")].map((n) => n.value)).toEqual([
    "7",
    "4",
    "3",
  ]);
  expect(within(dialog).getAllByRole("button").map((node) => node.textContent).slice(-2)).toEqual([
    "Cancel",
    "Add storage",
  ]);
});

test("says what each kind needs under its field, and sends nothing", async () => {
  const { dialog } = renderDialog();
  await act(async () => fireEvent.click(button(dialog, "Add storage")));
  expect(errorOf(textbox(dialog, "Name"))).toBe("Give the storage a name.");
  expect(errorOf(textbox(dialog, "Endpoint"))).toBe("Enter the storage's endpoint.");
  expect(errorOf(secret(dialog, "Secret key"))).toBe("Enter the secret key.");

  await act(async () => fireEvent.click(within(dialog).getByRole("radio", { name: /^SFTP/ })));
  await act(async () => fireEvent.click(within(dialog).getByRole("radio", { name: /^A password/ })));
  await act(async () => fireEvent.click(button(dialog, "Add storage")));
  expect(errorOf(textbox(dialog, "Host"))).toBe("Enter the SFTP server's host.");
  expect(errorOf(secret(dialog, "Password"))).toBe("Enter the password.");
  expect(post).not.toHaveBeenCalled();
});

test("adds an S3 storage, tested by the API on save, and says so", async () => {
  post.mockResolvedValue({ data: s3, response: { ok: true, status: 201 } });
  const { dialog, onOpenChange } = renderDialog();
  fill(textbox(dialog, "Name"), " Backups ");
  fill(textbox(dialog, "Endpoint"), "http://s3:7070");
  fill(textbox(dialog, "Region"), "us-east-1");
  fill(textbox(dialog, "Bucket"), "zill-backups");
  fill(textbox(dialog, "Access key"), "zill-dev");
  fill(secret(dialog, "Secret key"), "zill-dev-secret-key");
  fill(number(dialog, "Daily"), "14");
  await act(async () => fireEvent.click(button(dialog, "Add storage")));

  expect(post).toHaveBeenCalledWith("/teams/{teamId}/backup-storages", {
    params: { path: { teamId: "t1" } },
    body: {
      name: "Backups",
      kind: "s3",
      keepDaily: 14,
      keepWeekly: 4,
      keepMonthly: 3,
      s3: {
        endpoint: "http://s3:7070",
        region: "us-east-1",
        bucket: "zill-backups",
        prefix: "",
        accessKey: "zill-dev",
        secretKey: "zill-dev-secret-key",
      },
    },
  });
  expect(toast.success).toHaveBeenCalledWith(
    "Backups added: Zillsh wrote a test object to it and deleted it again.",
  );
  expect(onOpenChange).toHaveBeenCalledWith(false);
  expect(refresh).toHaveBeenCalled();
});

test("SFTP with its own key: once added, its public key to copy, and Test connection, which records the host key", async () => {
  post.mockResolvedValueOnce({ data: box, response: { ok: true, status: 201 } });
  get.mockResolvedValue({ data: { publicKey: "ssh-ed25519 AAAAC3Nz zill" }, response: { ok: true, status: 200 } });
  const { dialog, onOpenChange } = renderDialog();
  await act(async () => fireEvent.click(within(dialog).getByRole("radio", { name: /^SFTP/ })));
  expect(within(dialog).getByRole("radio", { name: /^Its own key/ }).getAttribute("aria-checked")).toBe("true");
  expect(within(dialog).queryByLabelText("Password")).toBeNull();
  expect(number(dialog, "Port").value).toBe("22");
  fill(textbox(dialog, "Name"), "Box");
  fill(textbox(dialog, "Host"), "u1.your-storagebox.de");
  fill(number(dialog, "Port"), "23");
  fill(textbox(dialog, "User"), "u1");
  fill(textbox(dialog, "Path"), "backups");
  await act(async () => fireEvent.click(button(dialog, "Add storage")));

  expect(post.mock.calls[0][1].body).toEqual({
    name: "Box",
    kind: "sftp",
    keepDaily: 7,
    keepWeekly: 4,
    keepMonthly: 3,
    sftp: { host: "u1.your-storagebox.de", port: 23, user: "u1", path: "backups" },
  });
  const step = screen.getByRole("dialog", { name: "Add the key of Box to u1.your-storagebox.de" });
  expect(step.textContent).toContain("authorized_keys of u1");
  expect((await within(step).findByRole("textbox", { name: "Public key" })).getAttribute("value")).toBe(
    "ssh-ed25519 AAAAC3Nz zill",
  );
  expect(get).toHaveBeenCalledWith("/teams/{teamId}/backup-storages/{storageId}/public-key", {
    params: { path: { teamId: "t1", storageId: "st2" } },
  });
  expect(onOpenChange).not.toHaveBeenCalled();

  post.mockResolvedValueOnce({
    data: { ok: false, error: "the login failed: it refused u1 with this key", storage: box },
    response: { ok: true, status: 200 },
  });
  await act(async () => fireEvent.click(button(step, "Test connection")));
  expect(within(step).getByRole("status").textContent).toBe("the login failed: it refused u1 with this key");
  post.mockResolvedValueOnce({
    data: {
      ok: true,
      error: null,
      storage: { ...box, status: "ready", sftp: { ...box.sftp!, hostKeyFingerprint: "SHA256:abc" } },
    },
    response: { ok: true, status: 200 },
  });
  await act(async () => fireEvent.click(button(step, "Test connection")));
  expect(post).toHaveBeenLastCalledWith("/teams/{teamId}/backup-storages/{storageId}/test", {
    params: { path: { teamId: "t1", storageId: "st2" } },
  });
  expect(within(step).getByRole("status").textContent).toBe(
    "Connected. Box is ready; its host key, SHA256:abc, is recorded.",
  );
  await act(async () => fireEvent.click(button(step, "Done")));
  expect(onOpenChange).toHaveBeenCalledWith(false);
});

test("SFTP with a password sends it, and closes once added", async () => {
  post.mockResolvedValue({
    data: { ...box, sftp: { ...box.sftp!, auth: "password" } },
    response: { ok: true, status: 201 },
  });
  const { dialog, onOpenChange } = renderDialog();
  await act(async () => fireEvent.click(within(dialog).getByRole("radio", { name: /^SFTP/ })));
  await act(async () => fireEvent.click(within(dialog).getByRole("radio", { name: /^A password/ })));
  fill(textbox(dialog, "Name"), "Box");
  fill(textbox(dialog, "Host"), "nas.example.com");
  fill(textbox(dialog, "User"), "zillsh");
  fill(textbox(dialog, "Path"), "/volume1/backups");
  fill(secret(dialog, "Password"), "a password");
  await act(async () => fireEvent.click(button(dialog, "Add storage")));
  expect(post.mock.calls[0][1].body.sftp).toEqual({
    host: "nas.example.com",
    port: 22,
    user: "zillsh",
    path: "/volume1/backups",
    password: "a password",
  });
  expect(toast.success).toHaveBeenCalledWith("Box added: test its connection, and backups can go to it.");
  expect(onOpenChange).toHaveBeenCalledWith(false);
});

test("a folder on a server: one of the servers without a folder, and the folder", async () => {
  post.mockResolvedValue({ data: { ...folder, status: "setting_up" }, response: { ok: true, status: 201 } });
  const { dialog } = renderDialog();
  await act(async () => fireEvent.click(within(dialog).getByRole("radio", { name: /^A folder on a server/ })));
  const server = within(dialog).getByRole("combobox", { name: "Server" }) as HTMLSelectElement;
  expect(Array.from(server.options).map((option) => option.textContent)).toEqual(["build-server", "web-1"]);
  fireEvent.change(server, { target: { value: "s2" } });
  fill(textbox(dialog, "Name"), "Folder");
  fill(textbox(dialog, "Folder"), "/srv/zillsh-backups");
  await act(async () => fireEvent.click(button(dialog, "Add storage")));
  expect(post.mock.calls[0][1].body).toMatchObject({
    kind: "server_folder",
    serverFolder: { serverId: "s2", folder: "/srv/zillsh-backups" },
  });
  expect(toast.success).toHaveBeenCalledWith("Folder added: Zillsh is setting up its folder on build-server.");
  cleanup();

  renderDialog(undefined, []);
  const empty = screen.getByRole("dialog");
  await act(async () => fireEvent.click(within(empty).getByRole("radio", { name: /^A folder on a server/ })));
  expect(empty.textContent).toContain("None of the team's servers can take one");
  expect(button(empty, "Add storage").disabled).toBe(true);
});

test("the API's refusals under their fields, and a refused test write over the form", async () => {
  const { dialog } = renderDialog();
  fill(textbox(dialog, "Name"), "Backups");
  fill(textbox(dialog, "Endpoint"), "s3");
  fill(textbox(dialog, "Region"), "us-east-1");
  fill(textbox(dialog, "Bucket"), "zill-backups");
  fill(textbox(dialog, "Access key"), "zill-dev");
  fill(secret(dialog, "Secret key"), "wrong");

  post.mockResolvedValueOnce({
    error: { message: ["s3.endpoint must be a URL address"] },
    response: { ok: false, status: 400 },
  });
  await act(async () => fireEvent.click(button(dialog, "Add storage")));
  expect(errorOf(textbox(dialog, "Endpoint"))).toBe("s3.endpoint must be a URL address");

  post.mockResolvedValueOnce({ error: { message: "This team has a storage named Backups" }, response: { ok: false, status: 409 } });
  await act(async () => fireEvent.click(button(dialog, "Add storage")));
  expect(errorOf(textbox(dialog, "Name"))).toBe("This team has a storage named Backups");

  post.mockResolvedValueOnce({
    error: { message: "Zillsh could not write to this storage: InvalidAccessKeyId: The key is wrong." },
    response: { ok: false, status: 422 },
  });
  await act(async () => fireEvent.click(button(dialog, "Add storage")));
  expect(within(dialog).getByRole("alert").textContent).toContain("InvalidAccessKeyId: The key is wrong.");
});

test("Edit S3: no kind; the secret key left empty keeps the stored one; Save waits for a change and sends what changed", async () => {
  patch.mockResolvedValue({ data: s3, response: { ok: true, status: 200 } });
  const { dialog, onOpenChange } = renderDialog(s3);
  expect(within(dialog).getByRole("heading", { name: "Edit Backups" })).toBeDefined();
  expect(within(dialog).queryByRole("radio")).toBeNull();
  expect(textbox(dialog, "Bucket").value).toBe("zill-backups");
  expect(secret(dialog, "Secret key").value).toBe("");
  expect(secret(dialog, "Secret key").getAttribute("placeholder")).toBe("Stored");
  expect(dialog.textContent).toContain("Leave it empty to keep the stored one.");
  expect(button(dialog, "Save").disabled).toBe(true);

  // Only the retention: the storage isn't tested again.
  fill(number(dialog, "Monthly"), "12");
  expect(button(dialog, "Save").disabled).toBe(false);
  await act(async () => fireEvent.click(button(dialog, "Save")));
  expect(patch).toHaveBeenCalledWith("/teams/{teamId}/backup-storages/{storageId}", {
    params: { path: { teamId: "t1", storageId: "st1" } },
    body: { keepDaily: 7, keepWeekly: 4, keepMonthly: 12 },
  });
  expect(onOpenChange).toHaveBeenCalledWith(false);
  cleanup();

  // A field of S3: the whole object, without the secret key.
  renderDialog(s3);
  const again = screen.getByRole("dialog");
  fill(textbox(again, "Path prefix"), "zill");
  await act(async () => fireEvent.click(button(again, "Save")));
  expect(patch.mock.lastCall![1].body).toEqual({
    keepDaily: 7,
    keepWeekly: 4,
    keepMonthly: 3,
    s3: { endpoint: "http://s3:7070", region: "us-east-1", bucket: "zill-backups", prefix: "zill", accessKey: "zill-dev" },
  });
});

test("Edit SFTP: its public key to copy while it logs in with it; a password, then back to the key with null", async () => {
  get.mockResolvedValue({ data: { publicKey: "ssh-ed25519 AAAAC3Nz zill" }, response: { ok: true, status: 200 } });
  patch.mockResolvedValue({ data: box, response: { ok: true, status: 200 } });
  const { dialog } = renderDialog(box);
  expect((await within(dialog).findByRole("textbox", { name: "Public key" })).getAttribute("value")).toBe(
    "ssh-ed25519 AAAAC3Nz zill",
  );
  expect(dialog.textContent).toContain("A new host or port forgets its host key");
  await act(async () => fireEvent.click(within(dialog).getByRole("radio", { name: /^A password/ })));
  expect(within(dialog).queryByRole("textbox", { name: "Public key" })).toBeNull();
  await act(async () => fireEvent.click(button(dialog, "Save")));
  expect(errorOf(secret(dialog, "Password"))).toBe("Enter the password.");
  fill(secret(dialog, "Password"), "a password");
  await act(async () => fireEvent.click(button(dialog, "Save")));
  expect(patch.mock.lastCall![1].body).toEqual({
    keepDaily: 7,
    keepWeekly: 4,
    keepMonthly: 3,
    sftp: { password: "a password" },
  });
  cleanup();

  renderDialog({ ...box, sftp: { ...box.sftp!, auth: "password" } });
  const withPassword = screen.getByRole("dialog");
  expect(secret(withPassword, "Password").getAttribute("placeholder")).toBe("Stored");
  await act(async () => fireEvent.click(within(withPassword).getByRole("radio", { name: /^Its own key/ })));
  await act(async () => fireEvent.click(button(withPassword, "Save")));
  expect(patch.mock.lastCall![1].body.sftp).toEqual({ password: null });
});

test("Edit a server folder whose set-up failed: Save sets it up again, as it is", async () => {
  patch.mockResolvedValue({ data: { ...folder, status: "setting_up" }, response: { ok: true, status: 200 } });
  const { dialog } = renderDialog(folder);
  expect(within(dialog).queryByRole("combobox", { name: "Server" })).toBeNull();
  expect(dialog.textContent).toContain("A folder on build-server");
  expect(dialog.textContent).toContain("Its set-up failed: save to set it up again.");
  expect(button(dialog, "Save").disabled).toBe(false);
  await act(async () => fireEvent.click(button(dialog, "Save")));
  expect(patch.mock.lastCall![1].body).toEqual({
    keepDaily: 7,
    keepWeekly: 4,
    keepMonthly: 3,
    serverFolder: { folder: "/srv/zillsh-backups" },
  });
  cleanup();

  renderDialog({ ...folder, status: "ready" });
  expect(button(screen.getByRole("dialog"), "Save").disabled).toBe(true);
});
