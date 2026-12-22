import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { CommandsProvider, useCurrentPageActions } from "@/components/kit/commands";
import {
  afterRead,
  afterRequest,
  changelogAt,
  mergePackages,
  notFollowed,
  systemInfo,
  systemInfoText,
  updateBanner,
  versionLine,
  type About,
  type ZillshUpdate,
} from "@/lib/about";
import { AboutView } from "./about";

const { get, post, refresh } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ api: { GET: get, POST: post } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const about: About = {
  version: "0.1.0",
  commit: "a5c1cd1",
  builtAt: "2026-12-13T09:30:00.000Z",
  mode: "docker",
  node: "26.14.0",
  postgres: "18.7",
  redis: "8.12.1",
  ansibleCore: "2.22.1",
  servers: 2,
  instances: 5,
  packages: [
    { name: "@nestjs/core", version: "12.0.1", license: "MIT" },
    { name: "zod", version: "4.1.0", license: "MIT" },
  ],
  serverTools: [{ name: "Odoo", license: "LGPL-3.0", url: "https://github.com/odoo/odoo" }],
};
const dashboard = {
  license: "MIT License\n\nCopyright (c) 2026 Zillsh contributors",
  packages: [
    { name: "next", version: "16.2.0", license: "MIT" },
    { name: "zod", version: "4.1.0", license: "MIT" },
  ],
};

/** GET /about/update as a developer sees it: the release and the status hidden. */
const hidden: ZillshUpdate = {
  version: "0.1.0",
  latest: null,
  checkedAt: null,
  updateAvailable: null,
  updatable: true,
  mayUpdate: false,
  status: null,
};
const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3600_000).toISOString();
/** As the first account sees it on an install with the updater, with v0.2.0 out. */
const available: ZillshUpdate = {
  ...hidden,
  latest: "v0.2.0",
  checkedAt: hoursAgo(3.1),
  updateAvailable: true,
  mayUpdate: true,
};
type Status = NonNullable<ZillshUpdate["status"]>;
const status = (state: Status["state"], more: Partial<Status> = {}): Status => ({
  state,
  version: "v0.2.0",
  from: "v0.1.0",
  startedAt: new Date().toISOString(),
  finishedAt: state === "running" ? null : new Date().toISOString(),
  message: null,
  ...more,
});
const answer = (data: ZillshUpdate) => ({ data, response: { ok: true, status: 200 } });

beforeEach(() => {
  get.mockResolvedValue(answer(hidden));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("the version line: version, commit and the build's day; in development, just that", () => {
  expect(versionLine(about)).toBe("0.1.0 · a5c1cd1 · built 13 Dec 2026");
  expect(versionLine({ ...about, mode: "development", commit: null, builtAt: null })).toBe("0.1.0 · development");
  expect(versionLine({ ...about, commit: null })).toBe("0.1.0 · built 13 Dec 2026");
});

test("the system info, as text for an issue; the team's counts only in a team", () => {
  expect(systemInfoText(systemInfo(about))).toBe(
    [
      "Zillsh: 0.1.0",
      "Commit: a5c1cd1",
      "Built: Dec 13, 2026, 9:30 AM UTC",
      "Install: Docker",
      "Node.js: 26.14.0",
      "PostgreSQL: 18.7",
      "Redis: 8.12.1",
      "ansible-core: 2.22.1",
      "Servers: 2",
      "Instances: 5",
    ].join("\n"),
  );
  const outside = systemInfo({ ...about, mode: "native", redis: null, servers: null, instances: null });
  expect(outside.map(([label]) => label)).not.toContain("Servers");
  expect(Object.fromEntries(outside)).toMatchObject({ Install: "Without Docker", Redis: "unknown" });
  expect(systemInfo({ ...about, mode: "kubernetes" })).toContainEqual(["Install", "Kubernetes"]);
});

test("both builds' packages once each, by name, with the parts that ship them", () => {
  expect(mergePackages(dashboard.packages, about.packages)).toEqual([
    { name: "@nestjs/core", version: "12.0.1", license: "MIT", parts: ["API"] },
    { name: "next", version: "16.2.0", license: "MIT", parts: ["Dashboard"] },
    { name: "zod", version: "4.1.0", license: "MIT", parts: ["Dashboard", "API"] },
  ]);
});

test("the page: what Zillsh is, its links, the system info and the licenses, folded", () => {
  render(<AboutView about={about} dashboard={dashboard} />);
  expect(screen.getByRole("heading", { level: 1, name: "About" })).toBeDefined();
  expect(screen.getByText("0.1.0 · a5c1cd1 · built 13 Dec 2026")).toBeDefined();
  const links = within(screen.getByRole("region", { name: "Links" }))
    .getAllByRole("link")
    .map((link) => [link.textContent, link.getAttribute("href"), link.getAttribute("target")]);
  expect(links).toEqual([
    ["GitHub repository", "https://github.com/herawais/zillsh", "_blank"],
    ["Documentation", "https://github.com/herawais/zillsh#readme", "_blank"],
    ["Report a bug", "https://github.com/herawais/zillsh/issues/new", "_blank"],
    ["Changelog", "https://github.com/herawais/zillsh/releases", "_blank"],
  ]);
  expect(screen.getByRole("link", { name: "Zillsh contributors" }).getAttribute("href")).toBe(
    "https://github.com/herawais/zillsh/graphs/contributors",
  );

  // The license and the lists are folded.
  const licenses = screen.getByRole("region", { name: "Licenses" });
  const folds = licenses.querySelectorAll("details");
  expect([...folds].map((fold) => [fold.querySelector("summary")!.textContent, fold.open])).toEqual([
    ["MIT License", false],
    ["Third-party packages 3", false],
    ["On your servers 1", false],
  ]);

  // The packages are searched by name or license.
  const list = within(licenses).getByRole("list", { name: "Third-party packages" });
  expect(within(list).getAllByRole("listitem")).toHaveLength(3);
  fireEvent.change(within(licenses).getByRole("searchbox", { name: "Search packages" }), { target: { value: "NEST" } });
  expect(within(list).getAllByRole("listitem").map((row) => row.textContent)).toEqual(["@nestjs/core 12.0.1APIMIT"]);
  fireEvent.change(within(licenses).getByRole("searchbox", { name: "Search packages" }), { target: { value: "GPL" } });
  expect(within(licenses).getByText("No package matches.")).toBeDefined();
});

test("Copy puts the system info on the clipboard; without one, it shows it selected to copy by hand", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  render(<AboutView about={about} dashboard={null} />);
  // Without the dashboard's build, no license text to fold.
  expect(screen.queryByText("MIT License", { selector: "summary" })).toBeNull();

  await act(() => fireEvent.click(screen.getByRole("button", { name: "Copy system info" })));
  expect(writeText).toHaveBeenCalledWith(systemInfoText(systemInfo(about)));
  expect(screen.getByRole("button", { name: "Copy system info" }).textContent).toBe("Copied");

  writeText.mockRejectedValue(new Error("not allowed"));
  await act(() => fireEvent.click(screen.getByRole("button", { name: "Copy system info" })));
  const text = screen.getByRole("textbox", { name: "System info" }) as HTMLTextAreaElement;
  expect(text.value).toBe(systemInfoText(systemInfo(about)));
});

test("the changelog at a release's tag, on GitHub; elsewhere, no link", () => {
  expect(changelogAt("https://github.com/herawais/zillsh", "v0.2.0")).toBe(
    "https://github.com/herawais/zillsh/blob/v0.2.0/CHANGELOG.md",
  );
  expect(changelogAt("https://git.example.com/ops/zillsh", "v0.2.0")).toBeNull();
});

test("following an update: asked, started, ended; an old success says nothing, a failure always does", () => {
  const now = Date.now();
  const before = status("succeeded", { version: "v0.1.0", startedAt: hoursAgo(48) });
  let follow = afterRead(notFollowed, { ...available, status: before }, now);
  expect(updateBanner(follow)).toBeNull();

  follow = afterRequest(follow, "v0.2.0");
  expect(updateBanner(follow)).toEqual({ kind: "updating", version: "v0.2.0" });
  // The updater hasn't started it yet: the status is the last update's.
  follow = afterRead(follow, { ...available, status: before }, now);
  expect(updateBanner(follow)).toEqual({ kind: "updating", version: "v0.2.0" });
  const started = status("running");
  follow = afterRead(follow, { ...available, status: started }, now);
  expect(follow.asked).toBeNull();
  expect(updateBanner(follow)).toEqual({ kind: "updating", version: "v0.2.0" });
  const ended = status("succeeded", { startedAt: started.startedAt, message: "Updated from v0.1.0 to v0.2.0." });
  follow = afterRead(follow, { ...hidden, version: "0.2.0", mayUpdate: true, status: ended }, now);
  expect(updateBanner(follow)).toEqual({ kind: "updated", version: "v0.2.0", message: "Updated from v0.1.0 to v0.2.0." });

  // Seen on its own, a failure is said; a running status older than 3 h is stuck, as the API has it.
  const read = (state: Status) => updateBanner(afterRead(notFollowed, { ...available, status: state }, now));
  expect(read(status("failed", { message: "Could not back up" }))).toEqual({
    kind: "failed",
    version: "v0.2.0",
    message: "Could not back up",
  });
  expect(read(status("running", { startedAt: hoursAgo(2.9) }))).toEqual({ kind: "updating", version: "v0.2.0" });
  expect(read(status("running", { startedAt: hoursAgo(3.1) }))).toBeNull();
});

function Offered() {
  const actions = useCurrentPageActions();
  return (
    <output aria-label="Offered">
      {actions.map((action) => `${action.label}${action.disabled ? " (disabled)" : ""}`).join(", ")}
    </output>
  );
}

/**
 * Whether the header's Update button is disabled, as assistive technology hears it: with
 * a reason it stays focusable (aria-disabled). Read afresh, as it renders anew.
 */
function updateDisabled(header: HTMLElement, hidden = false) {
  const button = within(header).getByRole("button", { name: "Update to v0.2.0", hidden }) as HTMLButtonElement;
  return button.disabled || button.getAttribute("aria-disabled") === "true";
}

function renderPage(mode: About["mode"] = "docker") {
  render(
    <CommandsProvider>
      <AboutView about={{ ...about, mode }} dashboard={null} />
      <Offered />
    </CommandsProvider>,
  );
  return {
    header: document.querySelector<HTMLElement>("[data-page-header]")!,
    zillsh: screen.getByRole("region", { name: "Zillsh" }),
    offered: () => screen.getByRole("status", { name: "Offered" }).textContent,
  };
}

/** Until GET /about/update's answer shows. */
async function answered() {
  await waitFor(() => expect(get).toHaveBeenCalledWith("/about/update"));
  await act(async () => {});
}

test("the first account: Update available with its changelog, Update in the page header and ⌘K, and what it asks", async () => {
  get.mockResolvedValue(answer(available));
  const { header, zillsh, offered } = renderPage();
  expect(within(header).getByRole("heading", { level: 1 }).textContent).toBe("About");
  expect(within(header).getByText("This Zillsh's version, licenses and system info.")).toBeDefined();
  expect(await within(zillsh).findByText("Update available: v0.2.0")).toBeDefined();
  expect(within(zillsh).getByRole("link", { name: "Changelog" }).getAttribute("href")).toBe(
    "https://github.com/herawais/zillsh/blob/v0.2.0/CHANGELOG.md",
  );
  expect(within(zillsh).queryByText(/first account|can't update itself/)).toBeNull();
  expect(offered()).toBe("Update to v0.2.0");

  fireEvent.click(within(header).getByRole("button", { name: "Update to v0.2.0" }));
  const dialog = await screen.findByRole("alertdialog", { name: "Update Zillsh to v0.2.0?" });
  expect(within(dialog).getByText(/backed up/).textContent).toBe(
    "Zillsh's database is backed up, the new release is built, and Zillsh restarts. The dashboard is unavailable for a few minutes meanwhile. Your managed servers and their instances keep running.",
  );
  expect(post).not.toHaveBeenCalled();
});

test("Update: the request, the banner through the restart's failed calls, then Updated and Reload", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  get.mockResolvedValue(answer(available));
  post.mockResolvedValue({
    data: { version: "v0.2.0", requestedBy: "u1", requestedAt: new Date().toISOString() },
    response: { ok: true, status: 202 },
  });
  const { header, offered } = renderPage();
  fireEvent.click(await within(header).findByRole("button", { name: "Update to v0.2.0" }));
  const dialog = await screen.findByRole("alertdialog", { name: "Update Zillsh to v0.2.0?" });
  await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Update" })));
  expect(post).toHaveBeenCalledWith("/about/update", { body: { version: "v0.2.0" } });

  // Disabled from the 202 on, so a second click can't ask again.
  const updating = () => screen.getByRole("region", { name: "Updating to v0.2.0…" });
  expect(updating().textContent).toContain("the dashboard is unavailable for a few minutes");
  const button = within(header).getByRole("button", { name: "Update to v0.2.0" }) as HTMLButtonElement;
  // Focusable while disabled, its reason its description.
  expect(button.getAttribute("aria-disabled")).toBe("true");
  expect(document.getElementById(button.getAttribute("aria-describedby")!)?.textContent).toBe("Zillsh is updating");
  expect(offered()).toBe("Update to v0.2.0 (disabled)");

  // Polled every few seconds: the updater not started yet, then Zillsh restarting.
  await act(() => vi.advanceTimersByTimeAsync(3000));
  expect(get).toHaveBeenCalledTimes(2);
  get.mockRejectedValue(new TypeError("Failed to fetch"));
  await act(() => vi.advanceTimersByTimeAsync(3000));
  get.mockResolvedValue({ error: { message: "Bad gateway" }, response: { ok: false, status: 502 } });
  await act(() => vi.advanceTimersByTimeAsync(3000));
  expect(get).toHaveBeenCalledTimes(4);
  expect(updating()).toBeDefined();
  expect(updateDisabled(header)).toBe(true);

  // Back, on the new release, which hasn't checked for a newer one yet.
  get.mockResolvedValue(
    answer({
      ...available,
      version: "0.2.0",
      latest: null,
      checkedAt: null,
      updateAvailable: null,
      status: status("succeeded", { message: "Updated from v0.1.0 to v0.2.0." }),
    }),
  );
  await act(() => vi.advanceTimersByTimeAsync(3000));
  const done = screen.getByRole("region", { name: "Updated to v0.2.0" });
  expect(done.textContent).toContain("Updated from v0.1.0 to v0.2.0.");
  expect(screen.queryByRole("region", { name: /^Updating/ })).toBeNull();
  expect(within(header).queryByRole("button", { name: /^Update/ })).toBeNull();
  await act(() => vi.advanceTimersByTimeAsync(30_000));
  expect(get).toHaveBeenCalledTimes(5); // no more polling once it ended

  fireEvent.click(within(done).getByRole("button", { name: "Reload" }));
  expect(refresh).toHaveBeenCalledTimes(1);
});

test("an update running when the page opens is followed; failed, the updater's message, and Update again", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  get.mockResolvedValue(answer({ ...available, status: status("running") }));
  const { header } = renderPage();
  expect(await screen.findByRole("region", { name: "Updating to v0.2.0…" })).toBeDefined();
  expect(updateDisabled(header)).toBe(true);

  const message =
    "The update to v0.2.0 failed before anything changed: v0.1.0 still runs. The details are in /var/log/zillsh-update.log.";
  get.mockResolvedValue(answer({ ...available, status: status("failed", { message }) }));
  await act(() => vi.advanceTimersByTimeAsync(3000));
  const failed = screen.getByRole("region", { name: "The update to v0.2.0 failed" });
  expect(failed.textContent).toContain(message);
  expect(screen.queryByRole("region", { name: /^Updat(ing|ed)/ })).toBeNull();
  expect(updateDisabled(header)).toBe(false);
  await act(() => vi.advanceTimersByTimeAsync(30_000));
  expect(get).toHaveBeenCalledTimes(2);
});

test("a refused request shows the API's message in the dialog, and nothing starts", async () => {
  get.mockResolvedValue(answer(available));
  post.mockResolvedValue({
    error: { message: "An update was asked for already, and the updater hasn't started it yet" },
    response: { ok: false, status: 409 },
  });
  const { header } = renderPage();
  fireEvent.click(await within(header).findByRole("button", { name: "Update to v0.2.0" }));
  const dialog = await screen.findByRole("alertdialog", { name: "Update Zillsh to v0.2.0?" });
  await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Update" })));
  expect(within(dialog).getByRole("alert").textContent).toBe(
    "An update was asked for already, and the updater hasn't started it yet",
  );
  expect(screen.queryByRole("region", { name: /^Updating/ })).toBeNull();
  // Under the open dialog, the page header is hidden from the accessibility tree.
  expect(updateDisabled(header, true)).toBe(false);
});

test.each([
  [
    "an owner or admin who isn't the first account sees the release, and whom to ask",
    { ...available, mayUpdate: false },
    ["Update available: v0.2.0", "Ask the first account, the one that set Zillsh up, to update."],
  ],
  [
    "the first account, on an install without the updater, sees the release and how to update",
    { ...available, updatable: false },
    [
      "Update available: v0.2.0",
      "This install can't update itself from the dashboard: run Zillsh's installer again on its server to update it.",
    ],
  ],
  ["up to date: when it was checked", { ...available, latest: "v0.1.0", updateAvailable: false }, ["Up to date", "· checked 3 h ago"]],
  ["a developer, from whom the API hides the release: nothing", hidden, []],
  [
    "the check off, or not run yet: nothing",
    { ...available, latest: null, checkedAt: null, updateAvailable: null },
    [],
  ],
] as [string, ZillshUpdate, string[]][])("%s, and no Update", async (_, update, lines) => {
  get.mockResolvedValue(answer(update));
  const { header, zillsh, offered } = renderPage();
  await answered();
  const shown = within(zillsh)
    .queryAllByText(/Update available|Ask the first account|can't update itself|Up to date|checked/)
    .map((line) => line.textContent);
  expect(shown).toEqual(lines);
  expect(within(header).queryByRole("button")).toBeNull();
  expect(offered()).toBe("");
});

test.each([true, false])("on Kubernetes, the helm command in place of Update (the first account: %s)", async (mayUpdate) => {
  get.mockResolvedValue(answer({ ...available, updatable: false, mayUpdate }));
  const { header, zillsh, offered } = renderPage("kubernetes");
  await answered();
  expect(within(zillsh).getByText("Update available: v0.2.0")).toBeDefined();
  expect((within(zillsh).getByRole("textbox", { name: "Update command" }) as HTMLInputElement).value).toBe(
    "helm upgrade <release> oci://registry-1.docker.io/herawais/zillsh --version 0.2.0 --reset-then-reuse-values",
  );
  expect(within(zillsh).getByText(/own name in place of <release>, and add its namespace/)).toBeDefined();
  expect(within(zillsh).queryByText(/first account|installer/)).toBeNull();
  expect(within(header).queryByRole("button")).toBeNull();
  expect(offered()).toBe("");
});

test("on Kubernetes, up to date: no command", async () => {
  get.mockResolvedValue(answer({ ...available, updatable: false, latest: "v0.1.0", updateAvailable: false }));
  const { zillsh } = renderPage("kubernetes");
  await answered();
  expect(within(zillsh).getByText("Up to date")).toBeDefined();
  expect(within(zillsh).queryByRole("textbox")).toBeNull();
});
