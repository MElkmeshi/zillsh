import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { ServerView } from "./server-view";

const { get, post, patch } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ api: { GET: get, POST: post, PATCH: patch } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
// The charts have tests of their own (metrics.test.tsx).
vi.mock("@/components/metrics", () => ({ ServerMetrics: () => null }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

const summary = { id: "r1", playbook: "server_bootstrap", createdAt: "", startedAt: null, finishedAt: null };
const server = {
  id: "s1",
  name: "web-1",
  host: "testserver",
  port: 22,
  user: "ubuntu",
  createdAt: "",
  publicKey: "ssh-ed25519 AAAA zill",
  thisServer: false,
  hostKeyFingerprint: "SHA256:abc",
};
const ready = {
  ...server,
  status: "ready" as const,
  facts: { ubuntuVersion: "24.04", postgresVersion: "16", nginxVersion: "1.24.0", uvVersion: "0.13.13" },
  latestRun: { ...summary, status: "success" as const },
};

test("a developer sees the status, facts and log, but no controls", () => {
  render(
    <ServerView
      team={{ id: "t1" }}
      initialServer={ready}
      initialRun={{ ...ready.latestRun, log: "PLAY RECAP\n", logLength: 11 }}
      canManage={false}
    />,
  );

  expect(screen.getByText("Ready")).toBeDefined();
  expect(screen.getByText("24.04")).toBeDefined();
  expect(screen.getByLabelText("Run log").textContent).toBe("PLAY RECAP\n");
  expect(screen.queryByRole("button", { name: /Bootstrap|Delete|Check connection/ })).toBeNull();
});

test("while a run is active it asks every 2 seconds, appends only new lines, and stops at the end", async () => {
  vi.useFakeTimers();
  const running = { ...summary, status: "running" as const };
  get.mockImplementation(async (path: string, { params }: { params: { query?: { logOffset: number } } }) => {
    if (path.endsWith("{runId}")) {
      const done = params.query?.logOffset === 7;
      return {
        data: { ...running, status: done ? "success" : "running", log: "line 2\n", logLength: 14 },
      };
    }
    return { data: { ...ready, latestRun: { ...running, status: "success" } } };
  });

  render(
    <ServerView
      team={{ id: "t1" }}
      initialServer={{ ...server, status: "bootstrapping", facts: null, latestRun: running }}
      initialRun={{ ...running, log: "line 1\n", logLength: 7 }}
      canManage
    />,
  );
  expect(get).not.toHaveBeenCalled();

  await act(() => vi.advanceTimersByTimeAsync(2000));

  expect(get).toHaveBeenCalledWith("/teams/{teamId}/servers/{serverId}/runs/{runId}", {
    params: { path: { teamId: "t1", serverId: "s1", runId: "r1" }, query: { logOffset: 7 } },
  });
  expect(screen.getByLabelText("Run log").textContent).toBe("line 1\nline 2\n");
  expect(screen.getByText("Ready")).toBeDefined();

  get.mockClear();
  await act(() => vi.advanceTimersByTimeAsync(6000));
  expect(get).not.toHaveBeenCalled();
});

test("an owner bootstraps again from the page header; deleting is in its ⋯ menu and the danger zone", async () => {
  render(
    <ServerView
      team={{ id: "t1" }}
      initialServer={ready}
      initialRun={{ ...ready.latestRun, log: "PLAY RECAP\n", logLength: 11 }}
      canManage
    />,
  );

  const primary = document.querySelectorAll("[data-primary-action]");
  expect(Array.from(primary).map((button) => button.textContent)).toEqual(["Bootstrap again"]);
  expect(screen.getByRole("navigation", { name: "Breadcrumb" }).textContent).toBe("Servers/web-1");
  // The page header: its name is the page's one heading, its SSH address a property.
  expect(screen.getAllByRole("heading", { level: 1 }).map((heading) => heading.textContent)).toEqual(["web-1"]);
  const header = document.querySelector("[data-page-header]") as HTMLElement;
  expect(header.contains(primary[0])).toBe(true);
  expect(within(header).getByRole("definition").textContent).toBe("ubuntu@testserver:22");

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "More actions" })));
  expect(screen.getByRole("menuitem", { name: "Delete server…" }).hasAttribute("data-destructive")).toBe(true);

  const zone = screen.getByRole("region", { name: "Danger zone" });
  expect(zone.textContent).toContain("Delete server…");
});

test("the server Zillsh runs on says so, and that the installer installed its key", () => {
  render(
    <ServerView
      team={{ id: "t1" }}
      initialServer={{ ...ready, host: "host.docker.internal", user: "root", thisServer: true }}
      initialRun={{ ...ready.latestRun, log: "PLAY RECAP\n", logLength: 11 }}
      canManage
    />,
  );

  // Properties, spaced apart: where it is, and as whom.
  const header = document.querySelector("[data-page-header]") as HTMLElement;
  expect(within(header).getAllByRole("definition").map((value) => value.textContent)).toEqual([
    "This server (where Zillsh runs)",
    "root",
  ]);
  expect(screen.queryByText(/root@host\.docker\.internal/)).toBeNull();
  expect(screen.getByText("Trusted host key:", { exact: false }).textContent).toBe("Trusted host key: SHA256:abc");
  expect(screen.getByRole("textbox", { name: "Zillsh's public key" })).toHaveProperty("readOnly", true);
  expect(screen.getByText("Zillsh's installer installed this key on the machine Zillsh runs on.")).toBeDefined();
  expect(screen.queryByRole("textbox", { name: "Command that installs it" })).toBeNull();
  expect(screen.queryByText(/Run the command on/)).toBeNull();
});

const unreachable = {
  ...server,
  status: "unreachable" as const,
  facts: null,
  latestRun: { ...summary, status: "failed" as const },
};
const failedLog = [
  "TASK [Gathering Facts] ****",
  'fatal: [testserver]: UNREACHABLE! => {"changed": false, "msg": "Failed to connect to the host via ssh: Permission denied (publickey).", "unreachable": true}',
  "PLAY RECAP ****",
].join("\n");

test("a failed bootstrap: a banner with its step and error, and Retry, which bootstraps again", async () => {
  post.mockResolvedValue({
    data: { ...summary, status: "queued", log: "", logLength: 0 },
    response: { ok: true, status: 202 },
  });
  render(
    <ServerView
      team={{ id: "t1" }}
      initialServer={unreachable}
      initialRun={{ ...unreachable.latestRun, log: failedLog, logLength: failedLog.length }}
      canManage
    />,
  );
  const banner = screen.getByRole("region", { name: "The last bootstrap failed" });
  expect(banner.textContent).toContain("at Gathering Facts");
  expect(banner.textContent).toContain("Failed to connect to the host via ssh: Permission denied (publickey).");
  await act(async () => fireEvent.click(within(banner).getByRole("button", { name: "Retry" })));
  expect(post).toHaveBeenCalledWith("/teams/{teamId}/servers/{serverId}/bootstrap", {
    params: { path: { teamId: "t1", serverId: "s1" } },
    body: {},
  });
  // Bootstrapping again: the banner goes.
  expect(screen.queryByRole("region", { name: "The last bootstrap failed" })).toBeNull();
});

test("a developer sees the failed bootstrap's banner without Retry", () => {
  render(
    <ServerView
      team={{ id: "t1" }}
      initialServer={unreachable}
      initialRun={{ ...unreachable.latestRun, log: failedLog, logLength: failedLog.length }}
      canManage={false}
    />,
  );
  const banner = screen.getByRole("region", { name: "The last bootstrap failed" });
  expect(within(banner).queryByRole("button")).toBeNull();
});

test("Edit sends only what changed; a new host warns first, then the steps of a new server follow", async () => {
  render(
    <ServerView
      team={{ id: "t1" }}
      initialServer={unreachable}
      initialRun={{ ...unreachable.latestRun, log: failedLog, logLength: failedLog.length }}
      canManage
    />,
  );
  const actions = Array.from(document.querySelectorAll("[data-page-actions] > *")).map(
    (node) => node.getAttribute("aria-label") ?? node.textContent,
  );
  expect(actions).toEqual(["Edit", "Bootstrap again", "More actions"]);

  // The name alone: no warning, only the name sent.
  patch.mockResolvedValueOnce({ data: { ...unreachable, name: "web-2" }, response: { ok: true, status: 200 } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Edit" })));
  let dialog = screen.getByRole("dialog", { name: "Edit web-1" });
  expect(within(dialog).getByRole("button", { name: "Save" })).toHaveProperty("disabled", true);
  fireEvent.change(within(dialog).getByRole("textbox", { name: "Name" }), { target: { value: "web-2" } });
  expect(within(dialog).queryByRole("status")).toBeNull();
  await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Save" })));
  expect(patch).toHaveBeenCalledWith("/teams/{teamId}/servers/{serverId}", {
    params: { path: { teamId: "t1", serverId: "s1" } },
    body: { name: "web-2" },
  });
  expect(screen.getAllByRole("heading", { level: 1 }).map((heading) => heading.textContent)).toEqual(["web-2"]);
  expect(screen.getByText("web-2 is saved.")).toBeDefined();

  // A new host: both warnings before saving; after it, New and the connection steps, without the banner.
  patch.mockResolvedValueOnce({
    data: { ...unreachable, name: "web-2", host: "10.0.0.9", status: "new", hostKeyFingerprint: null },
    response: { ok: true, status: 200 },
  });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Edit" })));
  dialog = screen.getByRole("dialog", { name: "Edit web-2" });
  fireEvent.change(within(dialog).getByRole("textbox", { name: "Host" }), { target: { value: "10.0.0.9" } });
  expect(within(dialog).getByRole("status").textContent).toBe(
    "Zillsh will ask you to confirm the new host key, then bootstrap again.Each instance's domain must point to the new address in DNS.",
  );
  await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Save" })));
  expect(patch).toHaveBeenLastCalledWith("/teams/{teamId}/servers/{serverId}", {
    params: { path: { teamId: "t1", serverId: "s1" } },
    body: { host: "10.0.0.9" },
  });
  expect(screen.getByText("New")).toBeDefined();
  expect(screen.getByRole("button", { name: "Check connection" })).toBeDefined();
  expect(screen.getByText("The host key is not confirmed yet.")).toBeDefined();
  expect(screen.queryByRole("region", { name: "The last bootstrap failed" })).toBeNull();
  expect(screen.getByText(/Check the connection below to confirm its new host key/)).toBeDefined();
});

test("a new port or user warns without DNS; a 409 shows its message in the dialog", async () => {
  patch.mockResolvedValue({
    error: { statusCode: 409, message: "Wait for the current run to finish." },
    response: { ok: false, status: 409 },
  });
  render(
    <ServerView
      team={{ id: "t1" }}
      initialServer={ready}
      initialRun={{ ...ready.latestRun, log: "PLAY RECAP\n", logLength: 11 }}
      canManage
    />,
  );
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Edit" })));
  const dialog = screen.getByRole("dialog", { name: "Edit web-1" });
  fireEvent.change(within(dialog).getByRole("spinbutton", { name: "SSH port" }), { target: { value: "2222" } });
  fireEvent.change(within(dialog).getByRole("textbox", { name: "SSH user" }), { target: { value: "deploy" } });
  expect(within(dialog).getByRole("status").textContent).toBe(
    "Zillsh will ask you to confirm the new host key, then bootstrap again.",
  );
  await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Save" })));
  expect(patch).toHaveBeenCalledWith("/teams/{teamId}/servers/{serverId}", {
    params: { path: { teamId: "t1", serverId: "s1" } },
    body: { port: 2222, user: "deploy" },
  });
  expect(within(dialog).getByRole("alert").textContent).toBe("Wait for the current run to finish.");
});

test("This server edits only its name", async () => {
  render(
    <ServerView
      team={{ id: "t1" }}
      initialServer={{ ...ready, host: "host.docker.internal", user: "root", thisServer: true }}
      initialRun={{ ...ready.latestRun, log: "PLAY RECAP\n", logLength: 11 }}
      canManage
    />,
  );
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Edit" })));
  const dialog = screen.getByRole("dialog", { name: "Edit web-1" });
  expect(within(dialog).getAllByRole("textbox").map((box) => box.getAttribute("id")?.split("-").pop())).toEqual(["name"]);
  expect(within(dialog).queryByRole("spinbutton")).toBeNull();
  expect(dialog.textContent).toContain("only its name changes");
});
