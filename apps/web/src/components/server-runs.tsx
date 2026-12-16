"use client";

import { Play as PlayIcon } from "lucide-react";
import { DataList } from "@/components/kit/data-list";
import { ListHeading } from "@/components/kit/list-heading";
import { ListToolbar } from "@/components/kit/list-toolbar";
import { useListParam } from "@/components/kit/pager";
import { StatusPill, statusWords } from "@/components/kit/status-pill";
import type { components } from "@/lib/api/schema";

/** A run as its row shows it, with its times already in words (formatted by the server). */
export type RunRow = Pick<components["schemas"]["RunSummaryDto"], "id" | "playbook" | "status"> & {
  started: string;
  took: string | null;
};

/**
 * A page of a server's playbook runs, newest first: search by playbook (the API
 * does, through ?q=), page through them. The latest one's log is above.
 */
export function ServerRuns({ runs, total, searching }: { runs: RunRow[]; total: number; searching: boolean }) {
  const [query, setQuery] = useListParam("q", 300);
  return (
    <section aria-label="Runs" className="flex flex-col gap-4 pt-2">
      <ListHeading title="Runs" count={total} />
      <ListToolbar search={{ placeholder: "Search runs", value: query, onChange: setQuery }} />
      <DataList
        pager={{ total }}
        columns={[
          { header: "Playbook", cell: (run) => <span className="font-mono text-mono">{run.playbook}</span> },
          { header: "Status", cell: (run) => <StatusPill status={statusWords.run[run.status]} /> },
          { header: "Started", cell: (run) => run.started },
          { header: "Took", cell: (run) => run.took ?? "–", align: "end" },
        ]}
        rows={runs}
        rowKey={(run) => run.id}
        icon={PlayIcon}
        empty={searching ? "No runs match the search." : "No runs yet."}
      />
    </section>
  );
}
