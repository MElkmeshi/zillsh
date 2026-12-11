import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { FailureBanner } from "./failure-banner";

afterEach(cleanup);

test("FailureBanner: what failed and at which step, the error's first line, then the action", () => {
  render(
    <FailureBanner
      title="The last update failed"
      step="Check out each repository"
      error="fatal: repository not found"
      action={<button type="button">Retry</button>}
    />,
  );
  const banner = screen.getByRole("region", { name: "The last update failed" });
  expect(banner.textContent).toBe("The last update failed at Check out each repositoryfatal: repository not foundRetry");
  expect(within(banner).getByText("fatal: repository not found").getAttribute("title")).toBe("fatal: repository not found");
  expect(within(banner).getByRole("button", { name: "Retry" })).toBeDefined();
  // A band edge to edge, like the record header above it; the glyph is decoration beside the words.
  expect(banner.className).toEqual(expect.stringContaining("-mx-(--inset)"));
  expect(within(banner).queryByRole("img")).toBeNull();
});

test("FailureBanner without a step or an action: the error alone, no button", () => {
  render(<FailureBanner title="The last bootstrap failed" error="Interrupted: Zillsh restarted during this run" />);
  const banner = screen.getByRole("region", { name: "The last bootstrap failed" });
  expect(banner.textContent).toBe("The last bootstrap failedInterrupted: Zillsh restarted during this run");
  expect(within(banner).queryByRole("button")).toBeNull();
});
