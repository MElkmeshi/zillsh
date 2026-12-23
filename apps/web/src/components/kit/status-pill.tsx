import type { components } from "@/lib/api/schema";
import { cn } from "@/lib/utils";

type Schemas = components["schemas"];
export type Tone = "good" | "warning" | "critical" | "neutral";

/**
 * A tone's glyph color and its word's color: today's dot and pill text, without the
 * tinted pill. A good word is Ink, its glyph still green: good is the normal state,
 * and a green word beside a green link read as one more link (the owner, 2026-12-14).
 */
const tones: Record<Tone, { glyph: string; word: string }> = {
  good: { glyph: "text-status-good", word: "text-foreground" },
  warning: { glyph: "text-status-warning", word: "text-status-warning-text" },
  critical: { glyph: "text-status-critical", word: "text-status-critical-text" },
  neutral: { glyph: "text-status-neutral", word: "text-status-neutral-text" },
};

// The color follows the word; anything not listed is grey.
const toneOf: Record<string, Tone> = {
  running: "good",
  succeeded: "good",
  ready: "good",
  applied: "good",
  creating: "warning",
  updating: "warning",
  bootstrapping: "warning",
  queued: "warning",
  removing: "warning",
  // Stopped by someone, on purpose: grey, with a glyph of its own (decision 0010).
  stopped: "neutral",
  restoring: "warning",
  "backing up": "warning",
  preparing: "warning",
  "in progress": "warning",
  applying: "warning",
  failed: "critical",
  unreachable: "critical",
  // What needs attention, on the team's Overview.
  "update failed": "critical",
  "instance failed": "critical",
  "backup overdue": "warning",
  "server failed": "critical",
  "disk over 90 %": "warning",
  "memory over 90 %": "warning",
  // A domain's certificate and its last DNS check (the Domains tab).
  issued: "good",
  "renewal failed": "warning",
  expiring: "warning",
  "points here": "good",
  "doesn't reach this instance": "critical",
  "not found in dns": "critical",
  "private address": "warning",
  "check failed": "warning",
  // Every address is Cloudflare's and the check didn't reach the instance: its hint says what to do (M21).
  "behind cloudflare's proxy": "warning",
  checking: "neutral",
  // A backup storage: a server folder while Zillsh sets it up; an SFTP one before its first test.
  "setting up": "warning",
  untested: "warning",
};

/** The glyph's shape: each kind of status has its own, so a status never depends on color. */
export type Shape = "filled" | "busy" | "queued" | "failed" | "unreachable" | "attention" | "stopped" | "hollow";

const busy = new Set([
  "creating",
  "updating",
  "bootstrapping",
  "removing",
  "restoring",
  "backing up",
  "preparing",
  "in progress",
  "applying",
  "checking",
  "setting up",
]);
const attention = new Set([
  "backup overdue",
  "disk over 90 %",
  "memory over 90 %",
  "renewal failed",
  "expiring",
  "private address",
  "check failed",
  "behind cloudflare's proxy",
  "untested",
]);

/** The tone and the shape of a status word, in any case. */
export function statusLook(status: string): { tone: Tone; shape: Shape } {
  const word = status.toLowerCase();
  const tone = toneOf[word] ?? "neutral";
  const shape: Shape =
    word === "queued"
      ? "queued"
      : busy.has(word)
        ? "busy"
        : attention.has(word)
          ? "attention"
          : word === "unreachable"
            ? "unreachable"
            : word === "stopped"
              ? "stopped"
              : tone === "critical"
                ? "failed"
                : tone === "good"
                  ? "filled"
                  : "hollow";
  return { tone, shape };
}

/** The 14px glyph, in currentColor. Decorative: the caller names it. */
function Glyph({ shape, className }: { shape: Shape; className?: string }) {
  const common = {
    "aria-hidden": true,
    viewBox: "0 0 14 14",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.5,
    strokeLinecap: "round" as const,
    className: cn("size-3.5 shrink-0", className),
    "data-shape": shape,
  };
  switch (shape) {
    case "filled":
      return (
        <svg {...common}>
          <circle cx="7" cy="7" r="5" fill="currentColor" stroke="none" />
        </svg>
      );
    case "busy":
      // A ring with a quarter arc that turns; it stands still under reduced motion (globals.css).
      return (
        <svg {...common}>
          <circle cx="7" cy="7" r="5.25" strokeOpacity="0.3" />
          <path d="M7 1.75a5.25 5.25 0 0 1 5.25 5.25" className="origin-center animate-status-turn" />
        </svg>
      );
    case "queued":
      return (
        <svg {...common}>
          <circle cx="7" cy="7" r="5.25" strokeDasharray="0.1 2.65" strokeWidth="1.75" />
        </svg>
      );
    case "failed":
      return (
        <svg {...common}>
          <circle cx="7" cy="7" r="5.25" />
          <path d="M5 5l4 4M9 5l-4 4" />
        </svg>
      );
    case "unreachable":
      return (
        <svg {...common}>
          <circle cx="7" cy="7" r="5.25" />
          <path d="M7 4.25v3.25" />
          <circle cx="7" cy="9.75" r="0.4" fill="currentColor" />
        </svg>
      );
    case "stopped":
      // A ring around a square, as a player's stop button.
      return (
        <svg {...common}>
          <circle cx="7" cy="7" r="5.25" />
          <rect x="5" y="5" width="4" height="4" rx="0.5" fill="currentColor" stroke="none" />
        </svg>
      );
    case "attention":
      return (
        <svg {...common} strokeLinejoin="round">
          <path d="M7 1.9 12.6 11.6H1.4Z" />
          <path d="M7 5.5v2.6" />
          <circle cx="7" cy="10" r="0.4" fill="currentColor" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <circle cx="7" cy="7" r="5" />
        </svg>
      );
  }
}

/**
 * A status as a glyph and its word, such as "● Running", in a round, Line-bordered
 * pill on Paper, without a tint: each kind of status has its own shape, and the glyph and the word keep the
 * word's color (a good word is Ink), never color alone. Pass the word to show, for example
 * `statusWords.server[s.status]`. `label` shows other words in its place, with
 * the status's look: "Expires Mar 12, 2027" for an issued certificate.
 */
export function StatusPill({ status, label }: { status: string; label?: string }) {
  const { tone, shape } = statusLook(status);
  return (
    <span data-status className={cn("inline-flex h-6 items-center gap-1.5 rounded-full border bg-card pr-2.5 pl-1.5 text-tag whitespace-nowrap", tones[tone].word)}>
      <Glyph shape={shape} className={tones[tone].glyph} />
      {label ?? status}
    </span>
  );
}

/**
 * The glyph alone, for narrow places (the sidebar's counts): the word is its
 * accessible name and its tooltip.
 */
export function StatusGlyph({ status, className }: { status: string; className?: string }) {
  const { tone, shape } = statusLook(status);
  return (
    <span role="img" aria-label={status} title={status} data-status-glyph className={cn("inline-flex", className)}>
      <Glyph shape={shape} className={tones[tone].glyph} />
    </span>
  );
}

/**
 * The words for the API's statuses. An instance being created or updated says so;
 * a running update is "Updating", a running backup "Backing up".
 */
export const statusWords = {
  server: {
    new: "New",
    // Zillsh is creating its machine at a provider, before its bootstrap (M23).
    creating: "Creating",
    bootstrapping: "Bootstrapping",
    ready: "Ready",
    unreachable: "Unreachable",
    failed: "Failed",
  } satisfies Record<Schemas["ServerDto"]["status"], string>,
  instance: {
    creating: "Creating",
    updating: "Updating",
    running: "Running",
    stopped: "Stopped",
    failed: "Failed",
    removing: "Removing",
  } satisfies Record<Schemas["InstanceDto"]["status"], string>,
  update: {
    queued: "Queued",
    running: "Updating",
    success: "Succeeded",
    failed: "Failed",
  } satisfies Record<Schemas["UpdateDto"]["status"], string>,
  backup: {
    queued: "Queued",
    running: "Backing up",
    success: "Succeeded",
    failed: "Failed",
  } satisfies Record<Schemas["BackupDto"]["status"], string>,
  /** Odoo's zip of a backup, built on a server before its first download (decision 0015). */
  zip: {
    queued: "Queued",
    running: "Preparing",
    success: "Ready",
    failed: "Failed",
  } satisfies Record<Schemas["RunDto"]["status"], string>,
  /** A restore of a backup into an instance, on its History (T-122). */
  restore: {
    queued: "Queued",
    running: "Restoring",
    success: "Succeeded",
    failed: "Failed",
  } satisfies Record<Schemas["HistoryItemDto"]["status"], string>,
  /** A version of an instance's odoo.conf or requirements.txt: applying while its run applies it. */
  settings: {
    pending: "Applying",
    applied: "Applied",
    failed: "Failed",
  } satisfies Record<Schemas["SettingsVersionDto"]["status"], string>,
  /** A playbook run on a server, whichever playbook it is. */
  run: {
    queued: "Queued",
    running: "In progress",
    success: "Succeeded",
    failed: "Failed",
  } satisfies Record<Schemas["RunSummaryDto"]["status"], string>,
  /** An instance's domains run: applying while it runs. */
  domainsRun: {
    queued: "Queued",
    running: "Applying",
    success: "Applied",
    failed: "Failed",
  } satisfies Record<Schemas["DomainsRunDto"]["status"], string>,
  /** A domain's certificate; an issued one shows its expiry instead. */
  certificate: {
    none: "None",
    issued: "Issued",
    failed: "Failed",
  } satisfies Record<Schemas["DomainDto"]["certificate"], string>,
  /** A domain's last Check DNS: does it reach this instance? */
  check: {
    points_here: "Points here",
    behind_cloudflare: "Behind Cloudflare's proxy",
    elsewhere: "Doesn't reach this instance",
    not_found: "Not found in DNS",
    private: "Private address",
    error: "Check failed",
  } satisfies Record<Schemas["DomainCheckDto"]["result"], string>,
  /** A backup storage: only a ready one takes backups. */
  storage: {
    untested: "Untested",
    setting_up: "Setting up",
    ready: "Ready",
    failed: "Failed",
    removing: "Removing",
  } satisfies Record<Schemas["StorageDto"]["status"], string>,
};

/** A server's status word. A cluster has no bootstrap, but a check. */
export const serverStatus = ({ kind, status }: Pick<Schemas["ServerDto"], "kind" | "status">) =>
  kind === "cluster" && status === "bootstrapping" ? "Checking" : statusWords.server[status];

/** Every word with a tone of its own: the API's statuses and what needs attention. */
export const knownStatusWords = Object.keys(toneOf);
