"use client";

import { Server as ServerIcon } from "lucide-react";
import { useState } from "react";
import { DeleteServerDialog } from "@/components/delete-server-dialog";
import { DataList } from "@/components/kit/data-list";
import { ListToolbar } from "@/components/kit/list-toolbar";
import { useListParam } from "@/components/kit/pager";
import { serverStatus, StatusPill, statusWords } from "@/components/kit/status-pill";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import type { components } from "@/lib/api/schema";
import { CLUSTER_PLACE } from "@/lib/cluster";
import { PROVIDER_NAMES } from "@/lib/providers";

/** A server, with the date it was added formatted by the server, so both render the same text. */
type Server = components["schemas"]["ServerSummaryDto"] & { added: string };

/**
 * A page of the team's servers, by name: search by name or host and filter by
 * status (the API does, through ?q= and ?status=), page through them, open one,
 * or delete it.
 */
export function ServersList({
  teamId,
  servers,
  total,
  searching,
  canManage,
}: {
  teamId: string;
  servers: Server[];
  /** All the servers the search and filter match, on every page. */
  total: number;
  searching: boolean;
  canManage: boolean;
}) {
  const [query, setQuery] = useListParam("q", 300);
  const [status, setStatus] = useListParam("status");
  const [deleting, setDeleting] = useState<Server | null>(null);
  const href = (server: Server) => `/teams/${teamId}/servers/${server.id}`;

  return (
    <>
      <ListToolbar
        search={{ placeholder: "Search servers", value: query, onChange: setQuery }}
        filters={
          <NativeSelect aria-label="Status" value={status} onChange={(event) => setStatus(event.target.value)}>
            <NativeSelectOption value="">All statuses</NativeSelectOption>
            {Object.entries(statusWords.server).map(([value, word]) => (
              <NativeSelectOption key={value} value={value}>
                {word}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        }
      />
      <DataList
        pager={{ total }}
        columns={[
          { header: "Name", cell: (server) => server.name },
          {
            header: "Address",
            cell: (server) =>
              server.host ? (
                <span className="font-mono text-mono text-secondary-foreground">
                  {server.user}@{server.host}:{server.port}
                </span>
              ) : (
                // A server Zillsh is creating has no address until its machine runs, and a cluster never has.
                <span className="text-muted-foreground">
                  {server.kind === "cluster"
                    ? CLUSTER_PLACE
                    : server.provider
                      ? `At ${PROVIDER_NAMES[server.provider]}, no address yet`
                      : "–"}
                </span>
              ),
          },
          { header: "Status", cell: (server) => <StatusPill status={serverStatus(server)} /> },
          { header: "Added", cell: (server) => server.added, align: "end" },
        ]}
        rows={servers}
        rowKey={(server) => server.id}
        rowLabel={(server) => server.name}
        rowHref={href}
        rowMenu={
          canManage
            ? (server) => [
                { label: "Open", href: href(server) },
                { label: server.kind === "cluster" ? "Remove cluster…" : "Delete server…", destructive: true, onClick: () => setDeleting(server) },
              ]
            : undefined
        }
        icon={ServerIcon}
        empty={searching ? "No servers match the search." : "No servers yet."}
      />
      {deleting && (
        <DeleteServerDialog
          key={deleting.id}
          teamId={teamId}
          server={deleting}
          open
          onOpenChange={(open) => !open && setDeleting(null)}
        />
      )}
    </>
  );
}
