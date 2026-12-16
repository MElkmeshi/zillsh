import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { StatusBanner } from "./status-banner";

afterEach(cleanup);

test("StatusBanner: the state, what it means, then its action, in a rounded box on the neutral surface", () => {
  render(
    <StatusBanner
      status="Stopped"
      title="shop is stopped"
      description="Its site answers with a page saying so."
      action={<button type="button">Start</button>}
    />,
  );
  const banner = screen.getByRole("region", { name: "shop is stopped" });
  expect(banner.textContent).toBe("shop is stoppedIts site answers with a page saying so.Start");
  expect(within(banner).getByRole("button", { name: "Start" })).toBeDefined();
  // 16px at its sides, 12px above and below, inset like the cards.
  expect([...banner.classList]).toEqual(
    expect.arrayContaining(["rounded-lg", "border", "bg-status-neutral-surface", "px-4", "py-3"]),
  );
  expect(banner.className).not.toContain("-mx-(--inset)");
  // The status's own glyph, as decoration beside the words.
  expect(banner.querySelector("svg")!.getAttribute("data-shape")).toBe("stopped");
  expect(within(banner).queryByRole("img")).toBeNull();
});

test("StatusBanner without an action has no button", () => {
  render(<StatusBanner status="Stopped" title="shop is stopped" description="Only owners and admins start it." />);
  expect(within(screen.getByRole("region", { name: "shop is stopped" })).queryByRole("button")).toBeNull();
});
