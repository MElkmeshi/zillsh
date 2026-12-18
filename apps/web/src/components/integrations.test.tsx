import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { Role } from "@/lib/roles";
import { CLOUDFLARE_TOKENS_URL, Integrations, type Integration } from "./integrations";

const { post, put, del, refresh, toast } = vi.hoisted(() => ({
  post: vi.fn(),
  put: vi.fn(),
  del: vi.fn(),
  refresh: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("@/lib/api/client", () => ({ api: { POST: post, PUT: put, DELETE: del } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("sonner", () => ({ toast }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const now = Date.parse("2026-12-17T12:00:00Z");
const passed: Integration = {
  kind: "cloudflare",
  testedAt: "2026-12-17T11:58:00Z",
  testError: null,
  zones: ["cf.zill.test", "shop.example.com"],
  addedAt: "2026-12-17T11:58:00Z",
};
const failed: Integration = { ...passed, testedAt: "2026-12-17T09:00:00Z", testError: "Cloudflare refused the token", zones: [] };
const path = { params: { path: { teamId: "t1" } } };

function renderTab(integrations: Integration[] | null, role: Role = "owner") {
  render(<Integrations teamId="t1" role={role} integrations={integrations} now={now} />);
}

const section = () => screen.getByRole("region", { name: "Cloudflare" });

async function openMore() {
  await act(async () => fireEvent.click(within(section()).getByRole("button", { name: "More actions for Cloudflare" })));
  return Array.from(screen.getByRole("menu").querySelectorAll('[role="menuitem"]')).map((node) => node.textContent);
}

test("without a token: what Cloudflare's is for, the permission it needs, where to create it, and Add token", () => {
  renderTab([]);
  const cloudflare = section();
  expect(cloudflare.querySelector("h2")!.textContent).toBe("Cloudflare");
  expect(cloudflare.textContent).toContain("Certificates for domains behind Cloudflare's proxy.");
  expect(cloudflare.textContent).toContain("The token needs one permission, Zone → DNS → Edit, for the zones you use.");
  const link = within(cloudflare).getByRole("link", { name: "Cloudflare's API Tokens page" });
  expect(link.getAttribute("href")).toBe(CLOUDFLARE_TOKENS_URL);
  expect(CLOUDFLARE_TOKENS_URL).toBe("https://dash.cloudflare.com/profile/api-tokens");
  expect(link.getAttribute("target")).toBe("_blank");
  expect(within(cloudflare).getAllByRole("button").map((button) => button.textContent)).toEqual(["Add token"]);
  expect(cloudflare.textContent).not.toContain("Stored");
});

test("with a token: Stored, the last test passed and when, its zones, then Test, Replace token… and Remove… in ⋯", async () => {
  renderTab([passed]);
  const cloudflare = section();
  const terms = Array.from(cloudflare.querySelectorAll("dt")).map((term) => term.textContent);
  const values = Array.from(cloudflare.querySelectorAll("dd")).map((value) => value.textContent);
  expect(terms).toEqual(["Token", "Last test", "Zones"]);
  expect(values).toEqual(["Stored", "Passed2 min ago", "cf.zill.testshop.example.com"]);
  expect(within(cloudflare).getByRole("list", { name: "Zones" }).querySelectorAll("li")).toHaveLength(2);
  // A good result: the good glyph, the word in Ink.
  expect(cloudflare.querySelector("[data-status] svg")!.getAttribute("data-shape")).toBe("filled");
  expect(cloudflare.textContent).toContain("Domains in these zones get their certificates through Cloudflare's DNS");
  expect(within(cloudflare).getAllByRole("button").map((button) => button.textContent || button.getAttribute("aria-label"))).toEqual([
    "Test",
    "Replace token…",
    "More actions for Cloudflare",
  ]);
  // Remove is never a button beside the others: the last, red item of ⋯.
  expect(await openMore()).toEqual(["Remove…"]);
  expect(screen.getByRole("menuitem", { name: "Remove…" }).hasAttribute("data-destructive")).toBe(true);
  // The token itself is nowhere: no field, no value.
  expect(document.querySelector("input")).toBeNull();
});

test("a failed last test: Failed and when, Cloudflare's words, and no zones until a test passes", () => {
  renderTab([failed]);
  const cloudflare = section();
  const values = Array.from(cloudflare.querySelectorAll("dd")).map((value) => value.textContent);
  expect(values).toEqual(["Stored", "Failed3 h ago", "None until a test passes"]);
  expect(cloudflare.querySelector("[data-status] svg")!.getAttribute("data-shape")).toBe("failed");
  expect(within(cloudflare).getByRole("alert").textContent).toBe("Cloudflare refused the token");
  expect(cloudflare.textContent).not.toContain("Domains in these zones");
  cleanup();
  // A token that passes but sees no zone: every domain keeps the HTTP check.
  renderTab([{ ...passed, zones: [] }]);
  expect(section().querySelectorAll("dd")[2].textContent).toBe("None: every domain keeps the HTTP check");
});

test("a developer is told only owners and admins see the integrations", () => {
  renderTab(null, "developer");
  expect(document.querySelector("[data-page-message]")!.textContent).toBe(
    "Only owners and admins see the team's integrations.",
  );
  expect(screen.queryByRole("region", { name: "Cloudflare" })).toBeNull();
  expect(screen.queryByRole("button")).toBeNull();
  cleanup();
  renderTab([], "admin");
  expect(within(section()).getByRole("button", { name: "Add token" })).toBeDefined();
});

test("Add token: a password field; nothing is sent empty; Cloudflare's refusal shows under the field, as the API words it", async () => {
  renderTab([]);
  await act(async () => fireEvent.click(within(section()).getByRole("button", { name: "Add token" })));
  const dialog = screen.getByRole("dialog", { name: "Add a Cloudflare token" });
  expect(dialog.textContent).toContain("Zillsh tests it with Cloudflare first, then keeps it encrypted. It's never shown again.");
  const field = within(dialog).getByLabelText("Token") as HTMLInputElement;
  expect(field.type).toBe("password");
  expect(dialog.textContent).toContain("An API token with Zone → DNS → Edit for the zones of the team's domains.");

  await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Add token" })));
  expect(put).not.toHaveBeenCalled();
  expect(field.getAttribute("aria-invalid")).toBe("true");

  put.mockResolvedValueOnce({
    error: { statusCode: 422, message: "Cloudflare refused the token" },
    response: { ok: false, status: 422 },
  });
  fireEvent.change(field, { target: { value: "not-a-real-token" } });
  await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Add token" })));
  expect(put).toHaveBeenCalledWith("/teams/{teamId}/integrations/cloudflare", { ...path, body: { token: "not-a-real-token" } });
  expect(field.getAttribute("aria-invalid")).toBe("true");
  const error = document.getElementById(field.getAttribute("aria-describedby")!.split(" ")[1])!;
  expect(error.getAttribute("data-slot")).toBe("field-error");
  expect(error.textContent).toBe("Cloudflare refused the token");
  // Under the field, not over the form.
  expect(dialog.querySelector("[data-slot=alert]")).toBeNull();

  // The API's 400 on the token's form goes under the field too.
  put.mockResolvedValueOnce({
    error: { statusCode: 400, message: ["token must be a Cloudflare API token: printable characters without spaces"] },
    response: { ok: false, status: 400 },
  });
  fireEvent.change(field, { target: { value: "two words" } });
  await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Add token" })));
  expect(dialog.textContent).toContain("token must be a Cloudflare API token: printable characters without spaces");
  expect(refresh).not.toHaveBeenCalled();
});

test("Add token stores a token that passes, closes, and refreshes the tab", async () => {
  put.mockResolvedValue({ data: passed, response: { ok: true, status: 200 } });
  renderTab([]);
  await act(async () => fireEvent.click(within(section()).getByRole("button", { name: "Add token" })));
  const dialog = screen.getByRole("dialog", { name: "Add a Cloudflare token" });
  fireEvent.change(within(dialog).getByLabelText("Token"), { target: { value: " zill-dev-cloudflare-token " } });
  await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Add token" })));
  expect(put).toHaveBeenCalledWith("/teams/{teamId}/integrations/cloudflare", {
    ...path,
    body: { token: "zill-dev-cloudflare-token" },
  });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(refresh).toHaveBeenCalled();
});

test("Replace token… asks for a new one in the same dialog, which keeps the old token if it fails", async () => {
  put.mockResolvedValue({ data: passed, response: { ok: true, status: 200 } });
  renderTab([passed]);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Replace token…" })));
  const dialog = screen.getByRole("dialog", { name: "Replace the Cloudflare token" });
  expect(dialog.textContent).toContain("keeps the old one if it fails");
  // Empty: the stored one is never put back in the field.
  expect((within(dialog).getByLabelText("Token") as HTMLInputElement).value).toBe("");
  fireEvent.change(within(dialog).getByLabelText("Token"), { target: { value: "new-token" } });
  await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Replace token" })));
  expect(put).toHaveBeenCalledWith("/teams/{teamId}/integrations/cloudflare", { ...path, body: { token: "new-token" } });
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("Test: the toast says how it went, in Cloudflare's words when it fails, and the tab refreshes", async () => {
  renderTab([passed]);
  post.mockResolvedValueOnce({ data: { ...passed, zones: ["cf.zill.test"] }, response: { ok: true, status: 200 } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Test" })));
  expect(post).toHaveBeenCalledWith("/teams/{teamId}/integrations/cloudflare/test", path);
  expect(toast.success).toHaveBeenCalledWith("The Cloudflare token works: it sees 1 zone.");
  expect(refresh).toHaveBeenCalledTimes(1);

  post.mockResolvedValueOnce({ data: { ...failed, testError: "Cloudflare didn't answer" }, response: { ok: true, status: 200 } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Test" })));
  expect(toast.error).toHaveBeenLastCalledWith("Cloudflare didn't answer");

  post.mockResolvedValueOnce({ error: { statusCode: 404, message: "No Cloudflare token" }, response: { ok: false, status: 404 } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Test" })));
  expect(toast.error).toHaveBeenLastCalledWith("Could not test the Cloudflare token: No Cloudflare token");
  expect(refresh).toHaveBeenCalledTimes(3);
});

test("Remove… asks first, then removes the token; a refusal shows in the dialog", async () => {
  renderTab([passed]);
  await openMore();
  await act(async () => fireEvent.click(screen.getByRole("menuitem", { name: "Remove…" })));
  const confirm = screen.getByRole("alertdialog", { name: "Remove the Cloudflare token?" });
  expect(confirm.textContent).toContain("The team's domains go back to the HTTP check at their next domains run.");
  expect(del).not.toHaveBeenCalled();

  del.mockResolvedValueOnce({ error: { statusCode: 403, message: "Forbidden resource" }, response: { ok: false, status: 403 } });
  await act(async () => fireEvent.click(within(confirm).getByRole("button", { name: "Remove token" })));
  expect(within(confirm).getByRole("alert").textContent).toBe("Forbidden resource");

  del.mockResolvedValueOnce({ response: { ok: true, status: 204 } });
  await act(async () => fireEvent.click(within(confirm).getByRole("button", { name: "Remove token" })));
  expect(del).toHaveBeenLastCalledWith("/teams/{teamId}/integrations/cloudflare", path);
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(refresh).toHaveBeenCalled();
});

// M23: Hetzner Cloud and DigitalOcean, where Add server creates servers (T-110).
const hetzner: Integration = { ...passed, kind: "hetzner", zones: [] };
const providerPath = (provider: string) => ({ params: { path: { teamId: "t1", provider } } });
const region = (name: string) => screen.getByRole("region", { name });

test("the sections, in order; each provider's says what it's for, the access its token needs, and where to make one", () => {
  renderTab([]);
  expect(Array.from(document.querySelectorAll("[data-form-section] h2")).map((title) => title.textContent)).toEqual([
    "Cloudflare",
    "Hetzner Cloud",
    "DigitalOcean",
  ]);
  const hetznerSection = region("Hetzner Cloud");
  expect(hetznerSection.textContent).toContain("New servers at Hetzner Cloud, created from Add server.");
  expect(hetznerSection.textContent).toContain("The token is a project token with Read & Write, from the project the servers go in.");
  const console = within(hetznerSection).getByRole("link", { name: "Hetzner's Console" });
  expect(console.getAttribute("href")).toBe("https://console.hetzner.com/projects");
  expect(console.getAttribute("target")).toBe("_blank");
  expect(hetznerSection.textContent).toContain("open the project, then Security → API tokens.");

  const digitalocean = region("DigitalOcean");
  expect(digitalocean.textContent).toContain("The token is a personal access token with Write scope.");
  expect(within(digitalocean).getByRole("link", { name: "DigitalOcean's API Tokens page" }).getAttribute("href")).toBe(
    "https://cloud.digitalocean.com/account/api/tokens",
  );
  for (const name of ["Hetzner Cloud", "DigitalOcean"]) {
    expect(within(region(name)).getAllByRole("button").map((button) => button.textContent)).toEqual(["Add token"]);
  }
});

test("a provider's stored token: Stored and its last test, no zones, where it's used, then Test, Replace token… and ⋯", () => {
  renderTab([hetzner, { ...hetzner, kind: "digitalocean", testError: "DigitalOcean refused the token" }]);
  const hetznerSection = region("Hetzner Cloud");
  expect(Array.from(hetznerSection.querySelectorAll("dt")).map((term) => term.textContent)).toEqual(["Token", "Last test"]);
  expect(Array.from(hetznerSection.querySelectorAll("dd")).map((value) => value.textContent)).toEqual([
    "Stored",
    "Passed2 min ago",
  ]);
  expect(within(hetznerSection).getByRole("link", { name: "Add server" }).getAttribute("href")).toBe("/teams/t1/servers/new");
  expect(hetznerSection.textContent).toContain("offers to create a server at Hetzner.");
  expect(within(hetznerSection).getAllByRole("button").map((button) => button.textContent || button.getAttribute("aria-label"))).toEqual([
    "Test",
    "Replace token…",
    "More actions for Hetzner Cloud",
  ]);
  expect(within(region("DigitalOcean")).getByRole("alert").textContent).toBe("DigitalOcean refused the token");
  // Cloudflare's section is as it was, without a token.
  expect(within(section()).getAllByRole("button").map((button) => button.textContent)).toEqual(["Add token"]);
  expect(document.querySelector("input")).toBeNull();
});

test("a developer sees no provider either", () => {
  renderTab(null, "developer");
  expect(screen.queryByRole("region", { name: "Hetzner Cloud" })).toBeNull();
  expect(screen.queryByRole("region", { name: "DigitalOcean" })).toBeNull();
});

test("Add token for Hetzner: its own words, its path, and Hetzner's refusal under the field", async () => {
  renderTab([]);
  await act(async () => fireEvent.click(within(region("Hetzner Cloud")).getByRole("button", { name: "Add token" })));
  const dialog = screen.getByRole("dialog", { name: "Add a Hetzner token" });
  expect(dialog.textContent).toContain("Zillsh tests it with Hetzner first, then keeps it encrypted. It's never shown again.");
  expect(dialog.textContent).toContain("A project token with Read & Write, from the project the team's servers go in.");
  const field = within(dialog).getByLabelText("Token") as HTMLInputElement;
  expect(field.type).toBe("password");

  await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Add token" })));
  expect(dialog.textContent).toContain("Paste the token Hetzner showed when you created it.");
  expect(put).not.toHaveBeenCalled();

  put.mockResolvedValueOnce({
    error: { statusCode: 422, message: "Hetzner refused the token" },
    response: { ok: false, status: 422 },
  });
  fireEvent.change(field, { target: { value: "not-a-real-token" } });
  await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Add token" })));
  expect(put).toHaveBeenCalledWith("/teams/{teamId}/integrations/{provider}", {
    ...providerPath("hetzner"),
    body: { token: "not-a-real-token" },
  });
  expect(field.getAttribute("aria-invalid")).toBe("true");
  expect(dialog.querySelector("[data-slot=field-error]")!.textContent).toBe("Hetzner refused the token");

  put.mockResolvedValueOnce({ data: hetzner, response: { ok: true, status: 200 } });
  fireEvent.change(field, { target: { value: "zill-dev-hetzner-token" } });
  await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Add token" })));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(refresh).toHaveBeenCalled();
});

test("Test and Replace token… on DigitalOcean's section use its paths and name", async () => {
  const digitalocean: Integration = { ...hetzner, kind: "digitalocean" };
  renderTab([digitalocean]);
  const own = region("DigitalOcean");
  post.mockResolvedValueOnce({ data: digitalocean, response: { ok: true, status: 200 } });
  await act(async () => fireEvent.click(within(own).getByRole("button", { name: "Test" })));
  expect(post).toHaveBeenCalledWith("/teams/{teamId}/integrations/{provider}/test", providerPath("digitalocean"));
  expect(toast.success).toHaveBeenCalledWith("The DigitalOcean token works.");

  put.mockResolvedValueOnce({ data: digitalocean, response: { ok: true, status: 200 } });
  await act(async () => fireEvent.click(within(own).getByRole("button", { name: "Replace token…" })));
  const dialog = screen.getByRole("dialog", { name: "Replace the DigitalOcean token" });
  expect(dialog.textContent).toContain("A personal access token with Write scope.");
  fireEvent.change(within(dialog).getByLabelText("Token"), { target: { value: "new-token" } });
  await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Replace token" })));
  expect(put).toHaveBeenCalledWith("/teams/{teamId}/integrations/{provider}", {
    ...providerPath("digitalocean"),
    body: { token: "new-token" },
  });
});

test("removing a provider's token asks first; while servers created there exist, the API's refusal shows", async () => {
  renderTab([hetzner]);
  await act(async () =>
    fireEvent.click(within(region("Hetzner Cloud")).getByRole("button", { name: "More actions for Hetzner Cloud" })),
  );
  await act(async () => fireEvent.click(screen.getByRole("menuitem", { name: "Remove…" })));
  const confirm = screen.getByRole("alertdialog", { name: "Remove the Hetzner token?" });
  expect(confirm.textContent).toContain("Add server no longer offers to create servers at Hetzner.");

  del.mockResolvedValueOnce({
    error: { statusCode: 409, message: "Remove the 2 servers created through Hetzner first" },
    response: { ok: false, status: 409 },
  });
  await act(async () => fireEvent.click(within(confirm).getByRole("button", { name: "Remove token" })));
  expect(within(confirm).getByRole("alert").textContent).toBe("Remove the 2 servers created through Hetzner first");

  del.mockResolvedValueOnce({ response: { ok: true, status: 204 } });
  await act(async () => fireEvent.click(within(confirm).getByRole("button", { name: "Remove token" })));
  expect(del).toHaveBeenLastCalledWith("/teams/{teamId}/integrations/{provider}", providerPath("hetzner"));
  expect(screen.queryByRole("alertdialog")).toBeNull();
});
