import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { InstanceBackupStorage, type PickableStorage } from "./instance-backup-storage";

const { patch, refresh } = vi.hoisted(() => ({ patch: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ api: { PATCH: patch } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const storages: PickableStorage[] = [
  { id: "st1", name: "Backups", isDefault: true, status: "ready" },
  { id: "st2", name: "Box", isDefault: false, status: "untested" },
  { id: "st3", name: "Folder", isDefault: false, status: "ready" },
  { id: "st4", name: "Old", isDefault: false, status: "removing" },
];

function renderPicker(backupStorageId: string | null, canPick = true, list = storages) {
  render(
    <InstanceBackupStorage
      teamId="t1"
      instance={{ id: "k3x9m2pa", name: "shop", backupStorageId }}
      storages={list}
      canPick={canPick}
    />,
  );
  return screen.getByRole("combobox", { name: "Backup storage" }) as HTMLSelectElement;
}

const options = (select: HTMLSelectElement) => Array.from(select.options).map((option) => option.textContent);

test("Default (<name>) first, then the storages; one being removed isn't offered; why one can't back up yet", () => {
  const select = renderPicker(null);
  expect(options(select)).toEqual(["Default (Backups)", "Backups", "Box (untested)", "Folder"]);
  expect(select.value).toBe("");
  expect(screen.getByRole("region", { name: "Backups" }).textContent).toContain(
    "Backups made before a change stay where they are.",
  );
  // Nothing changed: no footer.
  expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
});

test("picking a storage saves it, then says where the next backups go; Default goes back to following it", async () => {
  patch.mockResolvedValue({ data: { instance: {}, update: null }, response: { ok: true, status: 200 } });
  const select = renderPicker(null);
  fireEvent.change(select, { target: { value: "st3" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save" })));
  expect(patch).toHaveBeenCalledWith("/teams/{teamId}/instances/{instanceId}", {
    params: { path: { teamId: "t1", instanceId: "k3x9m2pa" } },
    body: { backupStorageId: "st3" },
  });
  expect(screen.getByRole("status").textContent).toBe("shop's next backups go to Folder.");
  expect(refresh).toHaveBeenCalled();
  cleanup();

  const picked = renderPicker("st3");
  expect(picked.value).toBe("st3");
  fireEvent.change(picked, { target: { value: "" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save" })));
  expect(patch.mock.lastCall![1].body).toEqual({ backupStorageId: null });
  expect(screen.getByRole("status").textContent).toBe("shop's next backups go to the default, Backups.");
});

test("the one it picks stays offered while it is removed; the API's refusal shows", async () => {
  patch.mockResolvedValue({
    error: { message: "Old is being removed: pick another storage" },
    response: { ok: false, status: 409 },
  });
  const select = renderPicker("st4");
  expect(options(select)).toContain("Old (being removed)");
  expect(select.value).toBe("st4");
  fireEvent.change(select, { target: { value: "st2" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save" })));
  expect(within(screen.getByRole("region", { name: "Backups" })).getByRole("alert").textContent).toBe(
    "Old is being removed: pick another storage",
  );
});

test("developers see it, disabled; a team without storage is sent to Settings", () => {
  const select = renderPicker("st3", false);
  expect(select.disabled).toBe(true);
  expect(screen.getByText("Only owners and admins change it.")).toBeDefined();
  cleanup();

  render(
    <InstanceBackupStorage
      teamId="t1"
      instance={{ id: "k3x9m2pa", name: "shop", backupStorageId: null }}
      storages={[]}
      canPick
    />,
  );
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(screen.getByRole("link", { name: "Add one in Settings" }).getAttribute("href")).toBe(
    "/teams/t1/settings/backup-storage",
  );
});
