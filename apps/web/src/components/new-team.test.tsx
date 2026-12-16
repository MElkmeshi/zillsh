import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { NewTeam } from "./new-team";

const { post, router } = vi.hoisted(() => ({ post: vi.fn(), router: { push: vi.fn(), refresh: vi.fn() } }));
vi.mock("@/lib/api/client", () => ({ api: { POST: post } }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const created = { data: { id: "t9", name: "Acme" }, response: { ok: true, status: 201 } };
const create = () => screen.getByRole("button", { name: "Create team" });

test("the first team: its name, then the domain and certificates, as in Settings", () => {
  render(<NewTeam first />);
  expect(screen.getByRole("heading", { level: 1, name: "Create your first team" })).toBeDefined();
  expect(screen.getAllByRole("region").map((section) => section.getAttribute("aria-label"))).toEqual([
    "The team",
    "Domain and certificates",
  ]);
  expect(screen.getByLabelText("Base domain")).toHaveProperty("required", false);
  expect(screen.getByLabelText("Certificates")).toHaveProperty("value", "none");
  expect(create()).toHaveProperty("disabled", true);
});

test("asks for the email only with Let's Encrypt, and creates the team with them in one request, then opens step 2", async () => {
  post.mockResolvedValue(created);
  render(<NewTeam />);

  expect(screen.queryByLabelText("Let's Encrypt email")).toBeNull();
  fireEvent.change(screen.getByLabelText("Team name"), { target: { value: "Acme" } });
  fireEvent.change(screen.getByLabelText("Base domain"), { target: { value: " odoo.acme.com " } });
  fireEvent.change(screen.getByLabelText("Certificates"), { target: { value: "letsencrypt" } });
  const email = screen.getByLabelText("Let's Encrypt email");
  expect(email).toHaveProperty("required", true);
  fireEvent.change(email, { target: { value: "ops@acme.com" } });
  fireEvent.change(screen.getByLabelText("Certificates"), { target: { value: "none" } });
  expect(screen.queryByLabelText("Let's Encrypt email")).toBeNull();
  fireEvent.change(screen.getByLabelText("Certificates"), { target: { value: "letsencrypt" } });
  fireEvent.change(screen.getByLabelText("Let's Encrypt email"), { target: { value: "ops@acme.com" } });
  fireEvent.click(create());

  expect(post).toHaveBeenCalledTimes(1);
  expect(post).toHaveBeenCalledWith("/teams", {
    body: { name: "Acme", baseDomain: "odoo.acme.com", tls: "letsencrypt", tlsEmail: "ops@acme.com" },
  });
  await waitFor(() => expect(router.push).toHaveBeenCalledWith("/teams/t9/setup"));
  expect(router.refresh).toHaveBeenCalled();
});

test("a name alone sends only the name; without a base domain there is nothing to certify", async () => {
  post.mockResolvedValue(created);
  render(<NewTeam />);
  fireEvent.change(screen.getByLabelText("Team name"), { target: { value: "Acme" } });
  fireEvent.change(screen.getByLabelText("Certificates"), { target: { value: "letsencrypt" } });
  fireEvent.change(screen.getByLabelText("Let's Encrypt email"), { target: { value: "ops@acme.com" } });
  fireEvent.change(screen.getByLabelText("Base domain"), { target: { value: "" } });
  fireEvent.click(create());

  expect(post).toHaveBeenCalledWith("/teams", { body: { name: "Acme" } });
  await waitFor(() => expect(router.push).toHaveBeenCalledWith("/teams/t9/setup"));
});

test("shows the API's refusal and stays on step 1", async () => {
  post.mockResolvedValue({
    error: { message: ["baseDomain must be a lower-case DNS name"] },
    response: { ok: false, status: 400 },
  });
  render(<NewTeam />);
  fireEvent.change(screen.getByLabelText("Team name"), { target: { value: "Acme" } });
  fireEvent.change(screen.getByLabelText("Base domain"), { target: { value: "Odoo.Acme.com" } });
  fireEvent.click(create());

  expect(await screen.findByText(/baseDomain must be a lower-case DNS name/)).toBeDefined();
  expect(router.push).not.toHaveBeenCalled();
});
