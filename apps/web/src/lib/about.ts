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
  kubernetes: "Kubernetes",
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

export type ZillshUpdate = components["schemas"]["ZillshUpdateDto"];
type UpdaterStatus = components["schemas"]["UpdaterStatusDto"];

/** The changelog at a release's tag, on GitHub; null for a repository elsewhere, whose files have no such address. */
export function changelogAt(repository: string, tag: string): string | null {
  return /^https:\/\/github\.com\/[^/]+\/[^/]+$/.test(repository) ? `${repository}/blob/${tag}/CHANGELOG.md` : null;
}

/** The command that updates a Helm install to a release, vX.Y.Z (decision 0016): the chart's version has no v. */
export function helmUpgrade(release: string): string {
  return `helm upgrade <release> oci://registry-1.docker.io/herawais/zillsh --version ${release.replace(/^v/, "")} --reset-then-reuse-values`;
}

/**
 * As the API has it: systemd stops the updater after 2 h, which leaves its status
 * saying running. Past 3 h, a running status is stuck, not running.
 */
const STUCK_MS = 3 * 60 * 60 * 1000;

function runs(status: UpdaterStatus, now: number): boolean {
  const started = status.startedAt ? Date.parse(status.startedAt) : NaN;
  return status.state === "running" && now - started <= STUCK_MS;
}

/**
 * Zillsh's own update as the About page follows it: the API's last answer and
 * when it came, the update this page asked for until the updater's status shows
 * it started (the status's start before it), and whether this page saw an update
 * run, so that its end is said.
 */
export type UpdateFollow = {
  update: ZillshUpdate | null;
  at: number;
  asked: { version: string; before: string | null } | null;
  watched: boolean;
};

export const notFollowed: UpdateFollow = { update: null, at: 0, asked: null, watched: false };

/** After an answer of GET /about/update: a new start in the status is the update asked for. */
export function afterRead(follow: UpdateFollow, update: ZillshUpdate, at: number): UpdateFollow {
  const asked = follow.asked && (update.status?.startedAt ?? null) === follow.asked.before ? follow.asked : null;
  const running = update.status !== null && runs(update.status, at);
  return { update, at, asked, watched: follow.watched || running };
}

/** After POST /about/update's 202: updating, until the updater's status says how it ended. */
export function afterRequest(follow: UpdateFollow, version: string): UpdateFollow {
  return { ...follow, asked: { version, before: follow.update?.status?.startedAt ?? null }, watched: true };
}

/**
 * The band under the page header: an update running (or asked for), the one this
 * page saw succeed, or the last one, failed. A status that is hidden from this
 * user is null, so is the band.
 */
export type UpdateBanner =
  | { kind: "updating"; version: string | null }
  | { kind: "updated"; version: string | null; message: string | null }
  | { kind: "failed"; version: string | null; message: string | null };

export function updateBanner({ update, at, asked, watched }: UpdateFollow): UpdateBanner | null {
  if (asked) return { kind: "updating", version: asked.version };
  const status = update?.status;
  if (!status) return null;
  switch (status.state) {
    case "running":
      return runs(status, at) ? { kind: "updating", version: status.version } : null;
    case "failed":
      return { kind: "failed", version: status.version, message: status.message };
    case "succeeded":
      return watched ? { kind: "updated", version: status.version, message: status.message } : null;
  }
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
