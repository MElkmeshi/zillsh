import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { DEFAULT_EVENTS } from "./destination-dialog";
import { TeamSetup } from "./team-setup";

const { post, router } = vi.hoisted(() => ({ post: vi.fn(), router: { push: vi.fn(), refresh: vi.fn() } }));
vi.mock("@/lib/api/client", () => ({ api: { POST: post } }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const team = { id: "t1", name: "Acme", role: "owner" as const };
const renderSetup = () => render(<TeamSetup team={team} breadcrumb={[{ label: "Setup" }]} />);
const invite = (role: string, token: string) => ({
  data: { id: token, role, token, expiresAt: "2026-12-21T09:00:00Z", createdAt: "2026-12-14T09:00:00Z" },
  response: { ok: true, status: 201 },
});

test("step 2: invite people and notifications, both optional, under the team's name", () => {
  renderSetup();
  expect(screen.getByRole("heading", { level: 1, name: "Set up Acme" })).toBeDefined();
  expect(screen.getAllByRole("region").map((section) => section.getAttribute("aria-label"))).toEqual([
    "Invite people",
    "Notifications",
  ]);
  expect(screen.getByRole("combobox", { name: "Role" })).toHaveProperty("value", "developer");
  expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([
    "Create invite link",
    "Add destination",
    "Skip for now",
    "Go to Acme",
  ]);
});

test("each invite link made here stays listed with its role, newest first", async () => {
  post.mockResolvedValueOnce(invite("developer", "tok-dev")).mockResolvedValueOnce(invite("admin", "tok-admin"));
  renderSetup();

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Create invite link" })));
  expect(post).toHaveBeenCalledWith("/teams/{teamId}/invites", {
    params: { path: { teamId: "t1" } },
    body: { role: "developer" },
  });
  expect(await screen.findByText("Invite link for a developer")).toBeDefined();
  expect(screen.getByRole("textbox", { name: "Invite link" })).toHaveProperty(
    "value",
    `${window.location.origin}/invite/tok-dev`,
  );

  fireEvent.change(screen.getByRole("combobox", { name: "Role" }), { target: { value: "admin" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Create invite link" })));
  await waitFor(() => expect(screen.getAllByRole("textbox", { name: "Invite link" })).toHaveLength(2));
  expect(screen.getAllByText(/^Invite link for /).map((title) => title.textContent)).toEqual([
    "Invite link for an admin",
    "Invite link for a developer",
  ]);
  expect(screen.getAllByRole("textbox", { name: "Invite link" }).map((box) => (box as HTMLInputElement).value)).toEqual(
    [`${window.location.origin}/invite/tok-admin`, `${window.location.origin}/invite/tok-dev`],
  );
});

test("Add destination opens the destination dialog; what it adds is listed by name and event count", async () => {
  post.mockResolvedValue({
    data: {
      id: "d1",
      name: "#acme-alerts",
      type: "slack",
      urlHint: "https://hooks.slack.com/…/x9Qa",
      events: DEFAULT_EVENTS,
      productionOnly: false,
      lastSuccessAt: null,
      lastFailureAt: null,
      lastError: null,
      createdAt: "2026-12-14T09:00:00Z",
      secret: null,
    },
    response: { ok: true, status: 201 },
  });
  renderSetup();
  expect(screen.queryByRole("list", { name: "Destinations added" })).toBeNull();

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Add destination" })));
  const dialog = screen.getByRole("dialog", { name: "Add destination" });
  fireEvent.change(within(dialog).getByRole("textbox", { name: "Name" }), { target: { value: "#acme-alerts" } });
  fireEvent.change(within(dialog).getByRole("textbox", { name: "URL" }), {
    target: { value: "https://hooks.slack.com/services/T0/B0/x9Qa" },
  });
  await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Add destination" })));

  expect(post).toHaveBeenCalledWith("/teams/{teamId}/destinations", expect.objectContaining({ params: { path: { teamId: "t1" } } }));
  const added = await screen.findByRole("list", { name: "Destinations added" });
  expect(within(added).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["#acme-alerts8 events"]);
});

test("Skip for now and Go to Acme both open the team's Overview", async () => {
  renderSetup();
  fireEvent.click(screen.getByRole("button", { name: "Skip for now" }));
  expect(router.push).toHaveBeenLastCalledWith("/teams/t1");
  router.push.mockClear();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Go to Acme" })));
  expect(router.push).toHaveBeenLastCalledWith("/teams/t1");
  expect(post).not.toHaveBeenCalled();
});
