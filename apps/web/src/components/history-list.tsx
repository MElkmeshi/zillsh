"use client";

import { ArchiveRestore, DatabaseBackup, History as HistoryIcon, RefreshCw, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { DataList } from "@/components/kit/data-list";
import { ListToolbar } from "@/components/kit/list-toolbar";
import { useListParam } from "@/components/kit/pager";
import { StatusPill, statusWords } from "@/components/kit/status-pill";
import { RunLogDialog, type RunLogRef } from "@/components/run-log-dialog";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { kindWords, type HistoryKind, type HistoryRow } from "@/lib/history";

/** Each kind's glyph, beside its word: a kind never depends on color. */
const kindIcons: Record<HistoryKind, LucideIcon> = {
  update: RefreshCw,
  backup: DatabaseBackup,
  restore: ArchiveRestore,
};

/** Each kind's status words: a running update is "Updating", a backup "Backing up", a restore "Restoring". */
const kindStatusWords = { update: statusWords.update, backup: statusWords.backup, restore: statusWords.restore };

/** "Log of the backup of Dec 8, 2026, 10:00 AM UTC": the row's button and its dialog's title. */
const logTitle = (row: HistoryRow) => `Log of the ${kindWords[row.kind].one.toLowerCase()} of ${row.moment}`;

/**
 * An instance's History (T-122): a page of its updates, backups and restores,
 * newest first, searched and filtered by kind and status on the server (?q=,
 * ?kind=, ?status=). An update's row opens its page; a backup's or a restore's
 * opens its run's log in place (RunLogDialog, as the Backups tab does), live
 * while it runs and at the error when it failed, and gives focus back to the
 * row when it closes.
 */
export function HistoryList({
  teamId,
  rows,
  total,
  searching,
  backups = true,
}: {
  teamId: string;
  rows: HistoryRow[];
  /** All the items the search and filters match, on every page. */
  total: number;
  searching: boolean;
  /** Whether the instance can be backed up where it runs: without, there are only updates to list. */
  backups?: boolean;
}) {
  const [query, setQuery] = useListParam("q", 300);
  const [kind, setKind] = useListParam("kind");
  const [status, setStatus] = useListParam("status");
  const [logOf, setLogOf] = useState<RunLogRef | null>(null);

  return (
    <>
      <ListToolbar
        search={{ placeholder: "Search history", value: query, onChange: setQuery }}
        filters={
          <>
            {backups && (
              <NativeSelect aria-label="Kind" value={kind} onChange={(event) => setKind(event.target.value)}>
                <NativeSelectOption value="">All kinds</NativeSelectOption>
                {Object.entries(kindWords).map(([value, words]) => (
                  <NativeSelectOption key={value} value={value}>
                    {words.many}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            )}
            {/* One status for the three kinds: a run's words. */}
            <NativeSelect aria-label="Status" value={status} onChange={(event) => setStatus(event.target.value)}>
              <NativeSelectOption value="">All statuses</NativeSelectOption>
              {Object.entries(statusWords.run).map(([value, word]) => (
                <NativeSelectOption key={value} value={value}>
                  {word}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </>
        }
      />
      <DataList
        pager={{ total }}
        columns={[
          { header: "When", cell: (row) => <span title={row.moment}>{row.when}</span> },
          {
            header: "What",
            cell: (row) => {
              const Icon = kindIcons[row.kind];
              return (
                <span data-kind={row.kind} className="inline-flex items-center gap-2">
                  <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  {kindWords[row.kind].one}
                </span>
              );
            },
          },
          {
            header: "Details",
            cell: ({ detail }) => (
              <span className="inline-flex max-w-xl gap-2 truncate align-bottom">
                <span className="shrink-0">{detail.text}</span>
                {detail.commit && <span className="font-mono text-mono text-muted-foreground">{detail.commit}</span>}
                {detail.more && <span className="truncate text-muted-foreground">{detail.more}</span>}
              </span>
            ),
          },
          { header: "Status", cell: (row) => <StatusPill status={kindStatusWords[row.kind][row.status]} /> },
          { header: "Took", cell: (row) => row.took ?? "–", align: "end" },
        ]}
        rows={rows}
        rowKey={(row) => `${row.kind}:${row.id}`}
        rowHref={(row) => row.href}
        rowOpen={(row) => {
          const run = row.run;
          if (!run) return undefined;
          return {
            label: logTitle(row),
            onOpen: () =>
              setLogOf({
                serverId: run.serverId,
                runId: run.runId,
                title: logTitle(row),
                description: run.description,
                words: kindStatusWords[row.kind],
              }),
          };
        }}
        icon={HistoryIcon}
        empty={searching ? "Nothing in the history matches the search." : backups ? "No updates, backups or restores yet." : "No updates yet."}
      />
      <RunLogDialog teamId={teamId} run={logOf} onClose={() => setLogOf(null)} />
    </>
  );
}
