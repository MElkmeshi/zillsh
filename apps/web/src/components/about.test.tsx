import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { mergePackages, systemInfo, systemInfoText, versionLine, type About } from "@/lib/about";
import { AboutView } from "./about";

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

afterEach(() => {
  cleanup();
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
