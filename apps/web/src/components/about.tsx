"use client";

import { ArrowUpRight, Check, CircleArrowUp, CircleCheck, Copy, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { CopyField } from "@/components/copy-field";
import { ConfirmDialog } from "@/components/kit/confirm-dialog";
import { FailureBanner } from "@/components/kit/failure-banner";
import { PageHeader } from "@/components/kit/page-header";
import { PageContent } from "@/components/kit/page-content";
import { Panel, panelRow, panelRows } from "@/components/kit/panel";
import { StatusBanner } from "@/components/kit/status-banner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  aboutLinks,
  afterRead,
  afterRequest,
  changelogAt,
  helmUpgrade,
  mergePackages,
  notFollowed,
  REPOSITORY,
  searchPackages,
  systemInfo,
  systemInfoText,
  updateBanner,
  versionLine,
  type About,
  type DashboardBuild,
  type UpdateBanner,
  type UpdateFollow,
} from "@/lib/about";
import { api } from "@/lib/api/client";
import { orThrow } from "@/lib/api/error-message";
import { timeAgo } from "@/lib/format";

/** How often the page reads the update's state while it runs. */
const POLL_MS = 3000;

/**
 * The About page (T-096): what Zillsh is and which build runs, where to go next,
 * the system info a bug report needs, who made it, and its licenses. Quiet, as
 * decision 0007 asks: panels, and the long lists folded. With T-101, whether a
 * newer release exists, and for the first account, Update, followed to its end.
 */
export function AboutView({ about, dashboard }: { about: About; dashboard: DashboardBuild | null }) {
  const rows = systemInfo(about);
  const { follow, banner, request } = useZillshUpdate();
  const [confirming, setConfirming] = useState(false);
  const update = follow.update;
  // Update: the first account, on an install with the updater, when a newer release exists.
  const offer = update?.mayUpdate && update.updatable && update.updateAvailable ? update.latest : null;
  const updating = banner?.kind === "updating";

  return (
    <div className="flex flex-1 flex-col gap-4 py-6">
      <PageHeader
        breadcrumb={[{ label: "About" }]}
        description="This Zillsh's version, licenses and system info."
        actions={
          offer
            ? {
                primary: {
                  label: `Update to ${offer}`,
                  icon: CircleArrowUp,
                  onClick: () => setConfirming(true),
                  disabled: updating,
                  reason: "Zillsh is updating",
                },
              }
            : undefined
        }
      />
      {banner && <Banner banner={banner} />}
      {offer && (
        <ConfirmDialog
          title={`Update Zillsh to ${offer}?`}
          description="Zillsh's database is backed up, the new release is built, and Zillsh restarts. The dashboard is unavailable for a few minutes meanwhile. Your managed servers and their instances keep running."
          confirmLabel="Update"
          onConfirm={() => request(offer)}
          open={confirming}
          onOpenChange={setConfirming}
        />
      )}
      <PageContent>
        <div className="flex flex-wrap items-start gap-4">
          <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-4">
            <Panel title="Zillsh">
              <div className="flex flex-col gap-1">
                <p className="font-medium">The open-source odoo.sh alternative.</p>
                <p className="text-muted-foreground">
                  Run Odoo on your own servers: create instances, attach your git repositories, push to deploy.
                </p>
              </div>
              <div className="flex flex-col gap-1">
                <p className="text-xs text-muted-foreground tabular-nums">{versionLine(about)}</p>
                <UpdateLine follow={follow} mode={about.mode} />
              </div>
            </Panel>
            <Licenses about={about} dashboard={dashboard} />
          </div>
          <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-4">
            <SystemInfo rows={rows} />
            <Panel title="Links">
              <ul className={panelRows}>
                <ExternalRow href={aboutLinks.repository}>GitHub repository</ExternalRow>
                <ExternalRow href={aboutLinks.documentation}>Documentation</ExternalRow>
                <ExternalRow href={aboutLinks.newIssue}>Report a bug</ExternalRow>
                <ExternalRow href={aboutLinks.changelog}>Changelog</ExternalRow>
              </ul>
            </Panel>
            <Panel title="Credits">
              <p>
                Made by the{" "}
                <a href={aboutLinks.contributors} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                  Zillsh contributors
                </a>
                .
              </p>
            </Panel>
          </div>
        </div>
      </PageContent>
    </div>
  );
}

/**
 * Zillsh's own update (T-101): GET /about/update once, then every few seconds
 * while an update runs. Zillsh restarts meanwhile, so a failed call changes
 * nothing; the next answer after the restart says how it ended.
 */
function useZillshUpdate() {
  const [follow, setFollow] = useState<UpdateFollow>(notFollowed);
  const read = useCallback(async () => {
    try {
      const { data } = await api.GET("/about/update");
      const at = Date.now();
      if (data) setFollow((current) => afterRead(current, data, at));
    } catch {
      // The dashboard is restarting: keep what is shown.
    }
  }, []);
  const banner = updateBanner(follow);
  const updating = banner?.kind === "updating";

  useEffect(() => {
    const first = setTimeout(read); // after the effect, not inside it
    return () => clearTimeout(first);
  }, [read]);
  useEffect(() => {
    if (!updating) return;
    const again = setInterval(read, POLL_MS);
    return () => clearInterval(again);
  }, [updating, read]);

  /** For the dialog: throws the API's message on a refusal, so the dialog shows it. */
  async function request(version: string) {
    const sent = await orThrow(api.POST("/about/update", { body: { version } }));
    setFollow((current) => afterRequest(current, sent.version));
  }

  return { follow, banner, request };
}

/**
 * Under the version line: a newer release, with its changelog, and who may update;
 * or "Up to date" and when that was checked. Nothing while unknown: before the
 * first check, with the check off, or for a developer, from whom the API hides it.
 * On Kubernetes, the helm command in place of Update, for all who see the release:
 * the cluster's access decides who can run it, not Zillsh's first account.
 */
function UpdateLine({ follow: { update, at }, mode }: { follow: UpdateFollow; mode: About["mode"] }) {
  if (!update || update.updateAvailable === null) return null;
  if (!update.updateAvailable || !update.latest) {
    return (
      <p className="flex items-center gap-1.5 text-xs">
        <CircleCheck aria-hidden className="size-3.5 text-status-good" />
        <span className="font-medium">Up to date</span>
        {update.checkedAt && <span className="text-muted-foreground">· checked {timeAgo(update.checkedAt, at)}</span>}
      </p>
    );
  }
  const changelog = changelogAt(REPOSITORY, update.latest);
  return (
    <div className="flex flex-col gap-1 text-xs">
      <p className="flex flex-wrap items-center gap-1.5">
        <CircleArrowUp aria-hidden className="size-3.5 text-primary" />
        <span className="font-medium tabular-nums">Update available: {update.latest}</span>
        {changelog && (
          <a href={changelog} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-primary hover:underline">
            Changelog
            <ArrowUpRight aria-hidden className="size-3" />
          </a>
        )}
      </p>
      {mode === "kubernetes" ? (
        <>
          <p className="text-muted-foreground">
            Zillsh runs on Kubernetes, so Helm updates it. Put your release&apos;s own name in place of &lt;release&gt;, and add its
            namespace with --namespace.
          </p>
          <CopyField label="Update command" value={helmUpgrade(update.latest)} />
        </>
      ) : !update.mayUpdate ? (
        <p className="text-muted-foreground">Ask the first account, the one that set Zillsh up, to update.</p>
      ) : (
        !update.updatable && (
          <p className="text-muted-foreground">
            This install can&apos;t update itself from the dashboard: run Zillsh&apos;s installer again on its server to update it.
          </p>
        )
      )}
    </div>
  );
}

/** Under the page header: the update running, the one this page saw succeed, or the last one, failed. */
function Banner({ banner }: { banner: UpdateBanner }) {
  const router = useRouter();
  const to = (version: string | null) => (version ? ` to ${version}` : "");
  switch (banner.kind) {
    case "updating":
      return (
        <StatusBanner
          status="Updating"
          title={`Updating${to(banner.version)}…`}
          description="Zillsh's database is backed up, the new release is built, and Zillsh restarts: the dashboard is unavailable for a few minutes. Your servers and instances keep running."
        />
      );
    case "updated":
      return (
        <StatusBanner
          status="Succeeded"
          title={`Updated${to(banner.version)}`}
          description={banner.message ?? "Reload the page to use it."}
          action={
            // Shown only after the page has read the API, so hydrated. The new dashboard is
            // another build, so Next.js loads the whole page again.
            <Button type="button" variant="outline" onClick={() => router.refresh()}>
              Reload
            </Button>
          }
        />
      );
    case "failed":
      return (
        <FailureBanner
          title={`The update${to(banner.version)} failed`}
          error={banner.message ?? "The updater gave no reason."}
        />
      );
  }
}

function ExternalRow({ href, children }: { href: string; children: ReactNode }) {
  return (
    <li className={panelRow}>
      <a href={href} target="_blank" rel="noreferrer" className="flex flex-1 items-center gap-2 hover:underline">
        {children}
        <ArrowUpRight aria-hidden className="ml-auto size-3.5 text-faint" />
      </a>
    </li>
  );
}

/** The system info, and Copy, which puts it on the clipboard as plain text. */
function SystemInfo({ rows }: { rows: [string, string][] }) {
  const text = systemInfoText(rows);
  const [copied, setCopied] = useState(false);
  const [byHand, setByHand] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setByHand(true); // no clipboard outside HTTPS: show the text, selected, to copy by hand
    }
  }

  return (
    <Panel
      title="System info"
      action={
        <Button type="button" variant="outline" size="sm" onClick={copy} aria-label="Copy system info">
          {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
          {copied ? "Copied" : "Copy"}
        </Button>
      }
    >
      {byHand ? (
        <textarea
          readOnly
          aria-label="System info"
          value={text}
          rows={rows.length}
          className="w-full resize-none rounded-lg border bg-background p-2 font-mono text-xs"
          ref={(element) => element?.select()}
        />
      ) : (
        <dl className={panelRows}>
          {rows.map(([label, value]) => (
            <div key={label} className={panelRow}>
              <dt className="w-28 shrink-0 text-muted-foreground">{label}</dt>
              <dd className="min-w-0 [overflow-wrap:anywhere] tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </Panel>
  );
}

const summary =
  "cursor-pointer py-1 font-medium marker:text-faint [&::-webkit-details-marker]:text-faint hover:text-foreground";

/** Zillsh's MIT license, then the packages both builds ship and the tools on managed servers: folded. */
function Licenses({ about, dashboard }: { about: About; dashboard: DashboardBuild | null }) {
  const packages = useMemo(() => mergePackages(dashboard?.packages ?? [], about.packages), [dashboard, about]);
  return (
    <Panel title="Licenses">
      <p>
        Zillsh is free software under the{" "}
        <a href={aboutLinks.license} target="_blank" rel="noreferrer" className="text-primary hover:underline">
          MIT License
        </a>
        .
      </p>
      {dashboard?.license && (
        <details>
          <summary className={summary}>MIT License</summary>
          <pre className="mt-2 font-mono text-xs whitespace-pre-wrap text-muted-foreground">{dashboard.license}</pre>
        </details>
      )}
      <details>
        <summary className={summary}>
          Third-party packages <span className="text-xs font-normal text-muted-foreground tabular-nums">{packages.length}</span>
        </summary>
        <Packages packages={packages} />
      </details>
      <details>
        <summary className={summary}>
          On your servers <span className="text-xs font-normal text-muted-foreground tabular-nums">{about.serverTools.length}</span>
        </summary>
        <ul className="mt-2 flex flex-col">
          {about.serverTools.map((tool) => (
            <li key={tool.name} className="flex min-h-11 items-center gap-3 border-b last:border-b-0">
              <a href={tool.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate hover:underline">
                {tool.name}
              </a>
              <span className="text-muted-foreground">{tool.license}</span>
            </li>
          ))}
        </ul>
      </details>
    </Panel>
  );
}

function Packages({ packages }: { packages: ReturnType<typeof mergePackages> }) {
  const id = useId();
  const [query, setQuery] = useState("");
  const shown = searchPackages(packages, query);
  return (
    <div className="mt-2 flex flex-col gap-2">
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-faint" />
        <label htmlFor={id} className="sr-only">
          Search packages
        </label>
        <Input
          id={id}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search by name or license"
          className="pl-9"
        />
      </div>
      {shown.length === 0 ? (
        <p className="text-xs text-muted-foreground">No package matches.</p>
      ) : (
        <ul aria-label="Third-party packages" className="flex flex-col">
          {shown.map((row) => (
            <li key={`${row.name}@${row.version}`} className="flex min-h-11 items-center gap-3 border-b last:border-b-0">
              <span className="min-w-0 flex-1 truncate">
                {row.name} <span className="text-muted-foreground tabular-nums">{row.version}</span>
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">{row.parts.join(", ")}</span>
              <span className="w-32 shrink-0 truncate text-right">{row.license}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
