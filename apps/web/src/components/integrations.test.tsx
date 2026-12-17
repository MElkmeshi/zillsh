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
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Add token" })));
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
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Add token" })));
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
