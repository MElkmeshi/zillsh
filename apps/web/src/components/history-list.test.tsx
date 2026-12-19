import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { HistoryRow } from "@/lib/history";
import { HistoryList } from "./history-list";

const { get, push, replace } = vi.hoisted(() => ({ get: vi.fn(), push: vi.fn(), replace: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ api: { GET: get } }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push, refresh: vi.fn() }),
  usePathname: () => "/teams/t1/instances/k3x9m2pa/history",
  useSearchParams: () => new URLSearchParams(),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks(); // offsetTop
});

const moment = "Dec 19, 2026, 10:00 AM UTC";
const update: HistoryRow = {
  kind: "update",
  id: "u1",
  status: "success",
  when: "2 h ago",
  moment,
  detail: { text: "Push", commit: "a1b2c3d", more: "Add the sale report" },
  took: "1m 10s",
  href: "/teams/t1/instances/k3x9m2pa/updates/u1",
};
const backup: HistoryRow = {
  kind: "backup",
  id: "b1",
  status: "failed",
  when: "1 h ago",
  moment: "Dec 19, 2026, 11:00 AM UTC",
  detail: { text: "Manual backup to Backups" },
  took: "12s",
  run: { serverId: "s1", runId: "r2", description: "Manual backup to Backups, run on web-1." },
};
const restore: HistoryRow = {
  kind: "restore",
  id: "x1",
  status: "running",
  when: "just now",
  moment: "Dec 19, 2026, 12:00 PM UTC",
  detail: { text: "Its backup has been deleted since" },
  took: null,
  run: { serverId: "s1", runId: "r3", description: "Restore of a backup deleted since, run on web-1." },
};
const backupLog = "Log of the backup of Dec 19, 2026, 11:00 AM UTC";
const restoreLog = "Log of the restore of Dec 19, 2026, 12:00 PM UTC";

function list(rows: HistoryRow[] = [restore, backup, update], searching = false) {
  render(<HistoryList teamId="t1" rows={rows} total={rows.length} searching={searching} />);
}
const cells = (row: HTMLElement) => within(row).getAllByRole("cell").map((cell) => cell.textContent);

/** The API's answer for a run, from `offset` on. */
const runAnswer = (id: string, status: "running" | "success" | "failed", log: string, offset = 0) => ({
  data: {
    id,
    playbook: "instance_backup",
    status,
    createdAt: "2026-12-19T11:00:00Z",
    startedAt: "2026-12-19T11:00:01Z",
    finishedAt: status === "running" ? null : "2026-12-19T11:00:13Z",
    log: log.slice(offset),
    logLength: log.length,
  },
  response: { ok: true, status: 200 },
});

test("the three kinds in one list, newest first: when, what with its glyph, details, status, took", () => {
  list();
  const table = document.querySelector("[data-list=primary]") as HTMLElement;
  expect(within(table).getAllByRole("columnheader").map((header) => header.textContent)).toEqual([
    "When",
    "What",
    "Details",
    "Status",
    "Took",
  ]);
  const [first, second, third] = within(table).getAllByRole("row").slice(1);
  // Each kind's status in its own words: a running restore is Restoring.
  expect(cells(first)).toEqual(["just now", "Restore", "Its backup has been deleted since", "Restoring", "–"]);
  expect(cells(second)).toEqual(["1 h ago", "Backup", "Manual backup to Backups", "Failed", "12s"]);
  expect(cells(third)).toEqual(["2 h ago", "Update", "Pusha1b2c3dAdd the sale report", "Succeeded", "1m 10s"]);
  // A kind is a glyph and a word, never color alone; the glyph is decorative.
  for (const [row, kind] of [[first, "restore"], [second, "backup"], [third, "update"]] as const) {
    const what = row.querySelector(`[data-kind="${kind}"]`)!;
    expect(what.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  }
  // The exact time, on hover.
  expect(within(third).getByText("2 h ago").getAttribute("title")).toBe(moment);
});

test("an update's row opens its page; a backup's and a restore's, their logs", async () => {
  list();
  expect(screen.getByRole("link", { name: "2 h ago" }).getAttribute("href")).toBe("/teams/t1/instances/k3x9m2pa/updates/u1");
  await act(async () => fireEvent.click(screen.getByRole("cell", { name: "Pusha1b2c3dAdd the sale report" })));
  expect(push).toHaveBeenCalledWith("/teams/t1/instances/k3x9m2pa/updates/u1");

  expect(screen.getByRole("button", { name: backupLog })).toBeTruthy();
  expect(screen.getByRole("button", { name: restoreLog })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /^Log of the update/ })).toBeNull();
});

const refused = [
  ...Array.from({ length: 30 }, (_, step) => `TASK [backup : Step ${step}] ****\nok: [server]\n`),
  "TASK [backup : Report a storage that cannot be reached] ****",
  'fatal: [server]: FAILED! => {"changed": false, "msg": "Could not reach SFTP storage"}',
  "",
  "PLAY RECAP ****",
  "",
].join("\n");

test("a failed backup's row opens its run's log, from its server, at the error", async () => {
  get.mockResolvedValue(runAnswer("r2", "failed", refused));
  vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (this: HTMLElement) {
    return this.hasAttribute("data-log-start") ? 1600 : 0;
  });
  list();

  // Anywhere on the row.
  await act(async () => fireEvent.click(screen.getByRole("cell", { name: "Manual backup to Backups" })));
  const dialog = await screen.findByRole("dialog", { name: backupLog });
  expect(get).toHaveBeenCalledWith("/teams/{teamId}/servers/{serverId}/runs/{runId}", {
    params: { path: { teamId: "t1", serverId: "s1", runId: "r2" }, query: { logOffset: 0 } },
  });
  const panel = dialog.querySelector("pre")!;
  await vi.waitFor(() => expect(panel.textContent).toBe(refused));
  expect(dialog.textContent).toContain("Failed");
  expect(dialog.textContent).toContain("Manual backup to Backups, run on web-1.");
  expect(panel.querySelector("[data-log-start]")!.textContent!.split("\n")[0]).toBe(
    "TASK [backup : Report a storage that cannot be reached] ****",
  );
  expect(panel.scrollTop).toBe(1600);
});

test("a running restore's log follows live, in a restore's words, and gives focus back to its row", async () => {
  const head = "TASK [restore : Restore the database] ****\n";
  get
    .mockResolvedValueOnce(runAnswer("r3", "running", head))
    .mockImplementation(async () => runAnswer("r3", "success", `${head}changed: [server]\n`, head.length));
  list();
  const open = screen.getByRole("button", { name: restoreLog });
  open.focus();
  // Enter on a button clicks it.
  await act(async () => fireEvent.click(open));
  const dialog = await screen.findByRole("dialog", { name: restoreLog });
  await vi.waitFor(() => expect(dialog.textContent).toContain("Restoring"));
  expect(dialog.textContent).toContain("Restore of a backup deleted since, run on web-1.");
  expect(get).toHaveBeenCalledWith("/teams/{teamId}/servers/{serverId}/runs/{runId}", {
    params: { path: { teamId: "t1", serverId: "s1", runId: "r3" }, query: { logOffset: 0 } },
  });
  await vi.waitFor(() => expect(dialog.textContent).toContain("Succeeded"), { timeout: 3_000 });
  expect(dialog.querySelector("pre")!.textContent).toBe(`${head}changed: [server]\n`);

  await act(async () => fireEvent.keyDown(document.activeElement!, { key: "Escape" }));
  await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await vi.waitFor(() => expect(document.activeElement).toBe(open));
});

test("a backup without a run opens nothing", async () => {
  list([{ ...backup, run: undefined }]);
  expect(screen.queryByRole("button", { name: backupLog })).toBeNull();
  await act(async () => fireEvent.click(screen.getByRole("cell", { name: "Manual backup to Backups" })));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(get).not.toHaveBeenCalled();
});

test("the toolbar: search, then Kind and Status, which filter on the server through the URL", async () => {
  list();
  const toolbar = document.querySelector("[data-list-toolbar]") as HTMLElement;
  expect(within(toolbar).getByRole("searchbox", { name: "Search history" })).toBeDefined();
  const kind = within(toolbar).getByRole("combobox", { name: "Kind" });
  const status = within(toolbar).getByRole("combobox", { name: "Status" });
  expect(within(kind).getAllByRole("option").map((option) => option.textContent)).toEqual([
    "All kinds",
    "Updates",
    "Backups",
    "Restores",
  ]);
  expect(within(status).getAllByRole("option").map((option) => option.textContent)).toEqual([
    "All statuses",
    "Queued",
    "In progress",
    "Succeeded",
    "Failed",
  ]);

  fireEvent.change(kind, { target: { value: "backup" } });
  await vi.waitFor(() =>
    expect(replace).toHaveBeenLastCalledWith("/teams/t1/instances/k3x9m2pa/history?kind=backup", { scroll: false }),
  );
  fireEvent.change(status, { target: { value: "failed" } });
  await vi.waitFor(() =>
    expect(replace).toHaveBeenLastCalledWith("/teams/t1/instances/k3x9m2pa/history?status=failed", { scroll: false }),
  );
});

test("empty, and empty for a search or a filter", () => {
  list([]);
  expect(screen.getByText("No updates, backups or restores yet.")).toBeDefined();
  cleanup();
  list([], true);
  expect(screen.getByText("Nothing in the history matches the search.")).toBeDefined();
});
