"use client";

import { ArrowUpRight, Check, Copy, Search } from "lucide-react";
import { useId, useMemo, useState, type ReactNode } from "react";
import { PageBar } from "@/components/kit/page-bar";
import { PageContent } from "@/components/kit/page-content";
import { Panel, panelRow, panelRows } from "@/components/kit/panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  aboutLinks,
  mergePackages,
  searchPackages,
  systemInfo,
  systemInfoText,
  versionLine,
  type About,
  type DashboardBuild,
} from "@/lib/about";

/**
 * The About page (T-096): what Zillsh is and which build runs, where to go next,
 * the system info a bug report needs, who made it, and its licenses. Quiet, as
 * decision 0007 asks: panels, and the long lists folded.
 */
export function AboutView({ about, dashboard }: { about: About; dashboard: DashboardBuild | null }) {
  const rows = systemInfo(about);
  return (
    <>
      <PageBar breadcrumb={[{ label: "About" }]} />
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
              <p className="text-xs text-muted-foreground tabular-nums">
                {versionLine(about)}
              </p>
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
    </>
  );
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
            <li key={tool.name} className="flex min-h-8 items-center gap-3 border-b last:border-b-0">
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
          className="h-7 pl-7"
        />
      </div>
      {shown.length === 0 ? (
        <p className="text-xs text-muted-foreground">No package matches.</p>
      ) : (
        <ul aria-label="Third-party packages" className="flex flex-col">
          {shown.map((row) => (
            <li key={`${row.name}@${row.version}`} className="flex min-h-8 items-center gap-3 border-b last:border-b-0">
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
