import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import type { components } from "@/lib/api/schema";
import { LoginAsDialog, userMatches, webAddress } from "./login-as-dialog";

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ api: { GET: get, POST: post } }));

beforeAll(() => {
  // jsdom has neither; cmdk measures its list and scrolls the selected user into view.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
  Element.prototype.scrollIntoView ??= () => {};
});

type User = components["schemas"]["OdooUserDto"];
const longName = `Zoë O'Brien, "QA" ${"de la Fuente ".repeat(12)}`.trim();
const users: User[] = [
  { login: "admin", name: "Mitchell Admin", kind: "internal" },
  { login: "portal", name: "Joel Willis", kind: "portal" },
  { login: "demo", name: "Marc Demo", kind: "internal" },
  { login: `o'brien "qa"+1@example.test<script>`, name: longName, kind: "internal" },
];
const listed = (list: User[] = users, truncated = false) => ({
  data: { users: list, truncated },
  response: { ok: true, status: 200 },
});
const link = "https://shop.zill.test/zillsh/login?token=eyJpIjoiazN4OW0ycGEifQ.c2ln";

/** The new tab as window.open gives it: blank, ours until it navigates. */
function fakeTab() {
  return { opener: {} as unknown, closed: false, document: { title: "" }, location: { replace: vi.fn() }, close: vi.fn() };
}
let tab: ReturnType<typeof fakeTab>;
let open: ReturnType<typeof vi.fn>;

beforeEach(() => {
  tab = fakeTab();
  open = vi.fn(() => tab);
  vi.stubGlobal("open", open);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

const onOpenChange = vi.fn();
function renderDialog() {
  render(<LoginAsDialog teamId="t1" instance={{ id: "k3x9m2pa", name: "shop" }} open onOpenChange={onOpenChange} />);
  return screen.getByRole("dialog", { name: "Log in to shop as…" });
}
const listOf = (dialog: HTMLElement) => within(dialog).getByRole("listbox", { name: "Users" });
const selectedOf = (dialog: HTMLElement) => within(listOf(dialog)).getByRole("option", { selected: true });
const linkCall = (login: string) => [
  "/teams/{teamId}/instances/{instanceId}/login-links",
  { params: { path: { teamId: "t1", instanceId: "k3x9m2pa" } }, body: { login } },
];

test("it reads the users when it opens: admin first and selected, portal users marked, long text cut with its title", async () => {
  let answer!: (value: unknown) => void;
  get.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  const dialog = renderDialog();
  expect(get).toHaveBeenCalledWith("/teams/{teamId}/instances/{instanceId}/odoo-users", {
    params: { path: { teamId: "t1", instanceId: "k3x9m2pa" } },
  });
  expect(within(dialog).getByRole("status").textContent).toBe("Reading the users…");
  expect(within(dialog).getByRole("button", { name: "Log in" })).toHaveProperty("disabled", true);
  // The search has focus from the start, for the keyboard.
  expect(within(dialog).getByRole("combobox", { name: "Search users" })).toBeDefined();
  expect(dialog.textContent).toContain("The login is recorded in Activity, under your name.");

  await act(async () => answer(listed()));
  expect(within(dialog).queryByRole("status")).toBeNull();
  const options = within(listOf(dialog)).getAllByRole("option");
  expect(options.map((option) => option.textContent)).toEqual([
    "Mitchell Admin, admin",
    "Joel Willis, portal, Portal",
    "Marc Demo, demo",
    `${longName}, o'brien "qa"+1@example.test<script>`,
  ]);
  expect(selectedOf(dialog).textContent).toBe("Mitchell Admin, admin");
  // Untrusted text, as text: nothing of it became markup; each part cut short, its title whole.
  expect(dialog.querySelector("script")).toBeNull();
  const awkward = options[3].querySelectorAll("bdi");
  expect([...awkward].map((part) => part.getAttribute("title"))).toEqual([longName, users[3].login]);
  expect([...awkward].every((part) => part.className.includes("truncate"))).toBe(true);
  // A sensible height, scrolling inside itself.
  expect(listOf(dialog).className).toContain("max-h-72");
  expect(within(dialog).getByRole("button", { name: "Log in" })).toHaveProperty("disabled", false);
  expect(dialog.textContent).not.toContain("more than 1,000");
});

test("a thousand users and more: all listed, and a line says only the first 1,000 are", async () => {
  const many = Array.from({ length: 1000 }, (_, index) => ({ login: `user${index}`, name: `User ${index}`, kind: "portal" as const }));
  get.mockResolvedValue(listed(many, true));
  const dialog = renderDialog();
  expect(await within(dialog).findByText(/It has more than 1,000 active users/)).toBeDefined();
  expect(within(listOf(dialog)).getAllByRole("option")).toHaveLength(1000);
});

test("a failed read shows the API's message, and Try again reads the users again", async () => {
  get.mockResolvedValueOnce({
    error: { statusCode: 503, message: "The server did not answer within 15 seconds" },
    response: { ok: false, status: 503 },
  });
  const dialog = renderDialog();
  const alert = await within(dialog).findByRole("alert");
  expect(alert.textContent).toContain("The server did not answer within 15 seconds");
  expect(within(dialog).getByRole("button", { name: "Log in" })).toHaveProperty("disabled", true);

  get.mockResolvedValueOnce(listed());
  await act(async () => fireEvent.click(within(alert).getByRole("button", { name: "Try again" })));
  expect(get).toHaveBeenCalledTimes(2);
  expect(selectedOf(dialog).textContent).toBe("Mitchell Admin, admin");
  expect(within(dialog).queryByRole("alert")).toBeNull();
});

test("the search matches name and login, every word, in any case; the first match is selected", async () => {
  get.mockResolvedValue(listed());
  const dialog = renderDialog();
  await within(dialog).findByRole("listbox", { name: "Users" });
  const search = within(dialog).getByRole("combobox", { name: "Search users" });

  await act(async () => fireEvent.change(search, { target: { value: "MARC" } }));
  expect(within(listOf(dialog)).getAllByRole("option").map((option) => option.textContent)).toEqual(["Marc Demo, demo"]);
  expect(selectedOf(dialog).textContent).toBe("Marc Demo, demo");

  await act(async () => fireEvent.change(search, { target: { value: "example.test o'brien" } }));
  expect(within(listOf(dialog)).getAllByRole("option")).toHaveLength(1);

  await act(async () => fireEvent.change(search, { target: { value: "nobody" } }));
  expect(within(listOf(dialog)).queryAllByRole("option")).toHaveLength(0);
  expect(dialog.textContent).toContain("No user matches the search.");
  expect(within(dialog).getByRole("button", { name: "Log in" })).toHaveProperty("disabled", true);
});

test("Log in opens the tab in the click, before the link exists, cuts its opener, then sends it to the link and closes", async () => {
  get.mockResolvedValue(listed());
  let answer!: (value: unknown) => void;
  post.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  const dialog = renderDialog();
  await within(dialog).findByRole("listbox", { name: "Users" });
  // A click picks a user; hovering doesn't.
  await act(async () => fireEvent.click(within(listOf(dialog)).getByRole("option", { name: /Marc Demo/ })));
  expect(selectedOf(dialog).textContent).toBe("Marc Demo, demo");

  await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Log in" })));
  expect(open).toHaveBeenCalledWith("", "_blank");
  expect(tab.opener).toBeNull();
  expect(post).toHaveBeenCalledWith(...linkCall("demo"));
  expect(within(dialog).getByRole("button", { name: "Logging in…" })).toHaveProperty("disabled", true);
  expect(tab.location.replace).not.toHaveBeenCalled();

  await act(async () => answer({ data: { url: link, expiresAt: "2026-12-17T10:01:00Z" }, response: { ok: true, status: 200 } }));
  expect(tab.location.replace).toHaveBeenCalledWith(link);
  expect(tab.close).not.toHaveBeenCalled();
  expect(onOpenChange).toHaveBeenCalledWith(false);
  // The link is a secret until used: nowhere on the page.
  expect(document.body.innerHTML).not.toContain("token=");
});

test("a double click makes one link and opens one tab", async () => {
  get.mockResolvedValue(listed());
  post.mockReturnValue(new Promise(() => {}));
  const dialog = renderDialog();
  await within(dialog).findByRole("listbox", { name: "Users" });
  const button = within(dialog).getByRole("button", { name: "Log in" });
  await act(async () => {
    fireEvent.click(button);
    fireEvent.click(button);
  });
  expect(open).toHaveBeenCalledOnce();
  expect(post).toHaveBeenCalledOnce();
});

test("Enter in the search logs in as the selected user; the arrow keys move the selection", async () => {
  get.mockResolvedValue(listed());
  post.mockResolvedValue({ data: { url: link, expiresAt: "2026-12-17T10:01:00Z" }, response: { ok: true, status: 200 } });
  const dialog = renderDialog();
  await within(dialog).findByRole("listbox", { name: "Users" });
  const search = within(dialog).getByRole("combobox", { name: "Search users" });
  await act(async () => fireEvent.keyDown(search, { key: "ArrowDown" }));
  expect(selectedOf(dialog).textContent).toBe("Joel Willis, portal, Portal");
  await act(async () => fireEvent.keyDown(search, { key: "Enter" }));
  expect(open).toHaveBeenCalledOnce();
  expect(post).toHaveBeenCalledWith(...linkCall("portal"));
  expect(tab.location.replace).toHaveBeenCalledWith(link);
});

test("a blocked tab: it says so plainly, and makes no link", async () => {
  get.mockResolvedValue(listed());
  open.mockReturnValue(null);
  const dialog = renderDialog();
  await within(dialog).findByRole("listbox", { name: "Users" });
  await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Log in" })));
  expect(within(dialog).getByRole("alert").textContent).toBe(
    "Your browser blocked the new tab. Allow pop-ups for this dashboard, then log in again.",
  );
  expect(post).not.toHaveBeenCalled();
  expect(onOpenChange).not.toHaveBeenCalled();
});

test("a refused link closes the tab and shows the API's message; a user gone (400) reads the list again", async () => {
  get.mockResolvedValue(listed());
  post.mockResolvedValueOnce({
    error: { statusCode: 409, code: "busy", message: "Odoo is restarting for a run on this instance: log in once it finishes" },
    response: { ok: false, status: 409 },
  });
  const dialog = renderDialog();
  await within(dialog).findByRole("listbox", { name: "Users" });
  await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Log in" })));
  expect(tab.close).toHaveBeenCalledOnce();
  expect(tab.location.replace).not.toHaveBeenCalled();
  expect(within(dialog).getByRole("alert").textContent).toBe(
    "Odoo is restarting for a run on this instance: log in once it finishes",
  );
  expect(get).toHaveBeenCalledOnce();
  expect(onOpenChange).not.toHaveBeenCalled();

  tab = fakeTab();
  post.mockResolvedValueOnce({
    error: { statusCode: 400, message: "This instance has no active user with that login" },
    response: { ok: false, status: 400 },
  });
  get.mockResolvedValue(listed(users.filter((user) => user.login !== "admin")));
  await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Log in" })));
  expect(tab.close).toHaveBeenCalledOnce();
  expect(within(dialog).getByRole("alert").textContent).toBe("This instance has no active user with that login");
  expect(get).toHaveBeenCalledTimes(2);
  expect(await within(dialog).findByRole("listbox", { name: "Users" })).toBeDefined();
  expect(selectedOf(dialog).textContent).toBe("Joel Willis, portal, Portal");
});

test("only an http or https link is opened", async () => {
  expect(webAddress(link)).toBe(link);
  expect(webAddress("http://shop.zill.test/zillsh/login?token=x")).toBe("http://shop.zill.test/zillsh/login?token=x");
  expect(webAddress("javascript:alert(1)")).toBeNull();
  expect(webAddress("data:text/html,hi")).toBeNull();
  expect(webAddress("/zillsh/login")).toBeNull();

  get.mockResolvedValue(listed());
  post.mockResolvedValue({ data: { url: "javascript:alert(1)", expiresAt: "2026-12-17T10:01:00Z" }, response: { ok: true, status: 200 } });
  const dialog = renderDialog();
  await within(dialog).findByRole("listbox", { name: "Users" });
  await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Log in" })));
  expect(tab.location.replace).not.toHaveBeenCalled();
  expect(tab.close).toHaveBeenCalledOnce();
  expect(within(dialog).getByRole("alert").textContent).toBe("Zillsh's link is not a web address, so it was not opened.");
});

test("userMatches: every word in the login or the name", () => {
  expect(userMatches(users[0], "mitchell ADMIN")).toBe(true);
  expect(userMatches(users[0], "admin demo")).toBe(false);
  expect(userMatches(users[0], "  ")).toBe(true);
});
