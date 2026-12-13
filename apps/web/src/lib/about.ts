// The About page's words (T-096): the version line, the system info and its
// text for an issue, and the packages of both builds in one list.
import type { components } from "@/lib/api/schema";
import { formatMoment } from "@/lib/format";

export type About = components["schemas"]["AboutDto"];
export type Package = components["schemas"]["PackageDto"];

/** What the dashboard's own build wrote (scripts/build-info.mjs): Zillsh's license and its packages. */
export type DashboardBuild = { license: string; packages: Package[] };

export const REPOSITORY = "https://github.com/herawais/zillsh";

/** Where the About page's links go: GitHub, until there is a site and a changelog. */
export const aboutLinks = {
  repository: REPOSITORY,
  documentation: `${REPOSITORY}#readme`,
  newIssue: `${REPOSITORY}/issues/new`,
  changelog: `${REPOSITORY}/releases`,
  contributors: `${REPOSITORY}/graphs/contributors`,
  license: `${REPOSITORY}/blob/main/LICENSE`,
};

const MODES: Record<About["mode"], string> = {
  docker: "Docker",
  native: "Without Docker",
  development: "Development",
};

/** The commit, "development" in a development stack, or null when the build wasn't given one. */
const commitOf = (about: About) => about.commit ?? (about.mode === "development" ? "development" : null);

/** "13 Dec 2026", the build's day in UTC. */
export function buildDay(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** "0.1.0 · a5c1cd1 · built 13 Dec 2026"; in development "0.1.0 · development". */
export function versionLine(about: About): string {
  return [about.version, commitOf(about), about.builtAt && `built ${buildDay(about.builtAt)}`]
    .filter(Boolean)
    .join(" · ");
}

/** The system info, as label and value: what a bug report needs. The team's counts only in a team. */
export function systemInfo(about: About): [string, string][] {
  const rows: [string, string | null][] = [
    ["Zillsh", about.version],
    ["Commit", commitOf(about) ?? "unknown"],
    ["Built", about.builtAt && formatMoment(about.builtAt)],
    ["Install", MODES[about.mode]],
    ["Node.js", about.node],
    ["PostgreSQL", about.postgres],
    ["Redis", about.redis ?? "unknown"],
    ["ansible-core", about.ansibleCore ?? "unknown"],
    ["Servers", about.servers === null ? null : String(about.servers)],
    ["Instances", about.instances === null ? null : String(about.instances)],
  ];
  return rows.filter((row): row is [string, string] => row[1] !== null);
}

/** The system info as plain text, a line each, ready to paste in an issue. */
export function systemInfoText(rows: [string, string][]): string {
  return rows.map(([label, value]) => `${label}: ${value}`).join("\n");
}

export type PackageRow = Package & { parts: ("Dashboard" | "API")[] };

/** The packages of both builds, once each by name and version, with the parts that ship them. */
export function mergePackages(dashboard: Package[], api: Package[]): PackageRow[] {
  const rows = new Map<string, PackageRow>();
  for (const [part, packages] of [
    ["Dashboard", dashboard],
    ["API", api],
  ] as const) {
    for (const { name, version, license } of packages) {
      const key = `${name}@${version}`;
      const row = rows.get(key) ?? { name, version, license, parts: [] };
      row.parts.push(part);
      rows.set(key, row);
    }
  }
  return [...rows.values()].sort(
    (a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version, "en", { numeric: true }),
  );
}

/** The rows whose name or license holds `query`, ignoring case. */
export function searchPackages(rows: PackageRow[], query: string): PackageRow[] {
  const text = query.trim().toLowerCase();
  if (!text) return rows;
  return rows.filter((row) => row.name.toLowerCase().includes(text) || row.license.toLowerCase().includes(text));
}
