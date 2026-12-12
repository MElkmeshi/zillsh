import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { InstanceGeneral, productionChange } from "./instance-general";

const { patch, refresh } = vi.hoisted(() => ({ patch: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ api: { PATCH: patch } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const shop = {
  id: "k3x9m2pa",
  name: "shop",
  serverName: "web-1",
  odooVersion: "17.0" as const,
  hostname: "shop.zill.test",
  production: false,
};

function renderGeneral(canSwitchProduction: boolean, instance = shop) {
  render(<InstanceGeneral teamId="t1" instance={instance} canSwitchProduction={canSwitchProduction} />);
}

test("name, server and version as text, not fields; no domain field, a line to the Domains tab instead", () => {
  renderGeneral(true);
  const facts = screen.getAllByRole("term").map((term) => [term.textContent, term.nextElementSibling?.textContent]);
  expect(facts).toEqual([
    ["Name", "shop"],
    ["Server", "web-1"],
    ["Odoo version", "17.0"],
  ]);
  expect(screen.queryAllByRole("textbox")).toEqual([]);
  const line = document.querySelector<HTMLElement>("[data-domains-line]")!;
  expect(line.textContent).toBe(
    "Its main domain is shop.zill.test. Add domains, choose the main one and renew certificates in the Domains tab.",
  );
  expect(within(line).getByRole("link", { name: "Domains tab" }).getAttribute("href")).toBe(
    "/teams/t1/instances/k3x9m2pa/domains",
  );
  // Nothing to save: Production asks on its own.
  expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  expect(screen.getByRole("switch", { name: "Production" }).hasAttribute("data-disabled")).toBe(false);
});

test("an owner switches production after a confirm that names what changes", async () => {
  patch.mockResolvedValue({ data: { instance: shop, update: { id: "u9" } }, response: { ok: true, status: 200 } });
  renderGeneral(true);
  await act(async () => fireEvent.click(screen.getByRole("switch", { name: "Production" })));
  const confirm = screen.getByRole("alertdialog", { name: "Make shop production?" });
  expect(confirm.textContent).toContain(productionChange("shop", true).description);
  expect(confirm.textContent).toContain("restarts Odoo");
  await act(async () => fireEvent.click(within(confirm).getByRole("button", { name: "Make it production" })));
  expect(patch).toHaveBeenCalledWith("/teams/{teamId}/instances/{instanceId}", {
    params: { path: { teamId: "t1", instanceId: "k3x9m2pa" } },
    body: { production: true },
  });
  const status = await screen.findByRole("status");
  expect(status.textContent).toContain("shop is production now.");
  expect(within(status).getByRole("link", { name: "View the update" }).getAttribute("href")).toBe(
    "/teams/t1/instances/k3x9m2pa/updates/u9",
  );
});

test("off production, the confirm says what goes back", () => {
  expect(productionChange("shop", false)).toEqual({
    title: "Take shop off production?",
    description: expect.stringContaining("Its mail is caught instead of sent"),
  });
});

test("an admin or a developer can't switch production", () => {
  renderGeneral(false);
  expect(screen.getByRole("switch", { name: "Production" }).hasAttribute("data-disabled")).toBe(true);
  expect(screen.getByText(/Only owners switch it/)).toBeDefined();
});
