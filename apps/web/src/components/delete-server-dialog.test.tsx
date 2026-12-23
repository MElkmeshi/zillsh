import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { CLUSTER_REMOVAL, DeleteServerDialog } from "./delete-server-dialog";

const { del, router, toast } = vi.hoisted(() => ({
  del: vi.fn(),
  router: { push: vi.fn(), refresh: vi.fn() },
  toast: { error: vi.fn() },
}));
vi.mock("@/lib/api/client", () => ({ api: { DELETE: del } }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("sonner", () => ({ toast }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const params = { params: { path: { teamId: "t1", serverId: "s2" } } };
const added = { id: "s2", name: "web-1", kind: "ssh" as const, provider: null, providerId: null };
const created = { id: "s2", name: "web-2", kind: "ssh" as const, provider: "hetzner" as const, providerId: "60000001" };

async function open(server: ComponentProps<typeof DeleteServerDialog>["server"]) {
  render(<DeleteServerDialog teamId="t1" server={server} trigger="Delete server…" />);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Delete server…" })));
  return screen.getByRole("alertdialog", { name: `Delete ${server.name}?` });
}

test("a server added by its address: no machine to offer, and the call is today's", async () => {
  del.mockResolvedValue({ response: { ok: true, status: 204 } });
  const dialog = await open(added);
  expect(dialog.textContent).toContain("Nothing on the server itself changes");
  expect(within(dialog).queryByRole("checkbox")).toBeNull();
  await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Delete server" })));
  expect(del).toHaveBeenCalledWith("/teams/{teamId}/servers/{serverId}", params);
  expect(router.push).toHaveBeenCalledWith("/teams/t1/servers");
});

test("a created server offers its machine, off by default: unticked, only the server goes", async () => {
  del.mockResolvedValue({ response: { ok: true, status: 204 } });
  const dialog = await open(created);
  expect(dialog.textContent).toContain("Its machine keeps running at Hetzner, and is billed, unless you delete it too.");
  const box = within(dialog).getByRole("checkbox", { name: "Also delete the machine at Hetzner" });
  expect(box.getAttribute("aria-checked")).toBe("false");
  expect(dialog.textContent).toContain("The machine 60000001 and its firewall, with everything on them.");
  await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Delete server" })));
  expect(del).toHaveBeenCalledWith("/teams/{teamId}/servers/{serverId}", params);
  expect(toast.error).not.toHaveBeenCalled();
});

test("ticked, it deletes the machine too, and says so on its button", async () => {
  del.mockResolvedValue({
    data: { machineDeleted: true, machineId: "60000001", firewallId: "2000001", error: null },
    response: { ok: true, status: 200 },
  });
  const dialog = await open(created);
  await act(async () => fireEvent.click(within(dialog).getByRole("checkbox", { name: "Also delete the machine at Hetzner" })));
  await act(async () =>
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete server and machine" })),
  );
  expect(del).toHaveBeenCalledWith("/teams/{teamId}/servers/{serverId}", { ...params, body: { deleteMachine: true } });
  expect(toast.error).not.toHaveBeenCalled();
  expect(router.push).toHaveBeenCalledWith("/teams/t1/servers");
  expect(screen.queryByRole("alertdialog")).toBeNull();
});

test("when the provider doesn't delete it, a toast that stays names the machine and the API's reason", async () => {
  const error =
    "Hetzner didn't delete the machine 60000001 (Hetzner refused the token). Delete it, and its firewall 2000001, in Hetzner's console.";
  del.mockResolvedValue({
    data: { machineDeleted: false, machineId: "60000001", firewallId: "2000001", error },
    response: { ok: true, status: 200 },
  });
  const dialog = await open(created);
  await act(async () => fireEvent.click(within(dialog).getByRole("checkbox", { name: "Also delete the machine at Hetzner" })));
  await act(async () =>
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete server and machine" })),
  );
  expect(toast.error).toHaveBeenCalledWith("web-2 is deleted from Zillsh, but its machine 60000001 at Hetzner isn't.", {
    description: error,
    duration: Infinity,
    closeButton: true,
  });
  // The server is gone either way: the list opens.
  expect(router.push).toHaveBeenCalledWith("/teams/t1/servers");
});

test("a refusal keeps the dialog open with the API's message; each opening starts unticked", async () => {
  del.mockResolvedValue({ error: { statusCode: 403, message: "Forbidden resource" }, response: { ok: false, status: 403 } });
  const dialog = await open(created);
  await act(async () => fireEvent.click(within(dialog).getByRole("checkbox", { name: "Also delete the machine at Hetzner" })));
  await act(async () =>
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete server and machine" })),
  );
  expect(within(dialog).getByRole("alert").textContent).toBe("Forbidden resource");
  await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" })));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Delete server…" })));
  const reopened = screen.getByRole("alertdialog", { name: "Delete web-2?" });
  expect(within(reopened).getByRole("checkbox", { name: "Also delete the machine at Hetzner" }).getAttribute("aria-checked")).toBe(
    "false",
  );
});

test("a created server without a machine yet offers its firewall only", async () => {
  const dialog = await open({ ...created, providerId: null });
  expect(dialog.textContent).toContain("Its firewall, if Hetzner has one for it: no machine was created yet.");
});

test("the cluster is removed, not deleted: what stays in it, and no machine", async () => {
  render(<DeleteServerDialog teamId="t1" server={{ ...added, name: "k8s", kind: "cluster" }} trigger="Remove cluster…" />);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Remove cluster…" })));
  const dialog = screen.getByRole("alertdialog", { name: "Remove k8s?" });
  expect(dialog.textContent).toContain(CLUSTER_REMOVAL);
  expect(within(dialog).queryByRole("checkbox")).toBeNull();
  expect(within(dialog).getByRole("button", { name: "Remove cluster" })).toBeDefined();
});
