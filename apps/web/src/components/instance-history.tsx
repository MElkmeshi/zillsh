import { cookies } from "next/headers";
import { HistoryList } from "@/components/history-list";
import { statusWords } from "@/components/kit/status-pill";
import { serverApi } from "@/lib/api/client";
import { historyRows, kindWords, type HistoryKind, type HistoryStatus } from "@/lib/history";
import { getInstance } from "@/lib/instance";
import { pageOf, totalOf } from "@/lib/paging";
import { requestTime } from "@/lib/request-time";

/** One value of a search parameter. */
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/**
 * An instance's History tab (T-122): a page of its updates, backups and restores
 * together, newest first, searched and filtered by kind and status on the
 * server. An update opens its page; a backup or a restore, its run's log.
 */
export async function InstanceHistory({
  teamId,
  instanceId,
  query,
}: {
  teamId: string;
  instanceId: string;
  /** The page's ?page=, ?q=, ?kind= and ?status=. */
  query: Record<string, string | string[] | undefined>;
}) {
  const instance = await getInstance(teamId, instanceId);
  const { offset, limit } = pageOf(query.page);
  const search = one(query.q)?.trim() || undefined;
  // Only the API's values; anything else lists them all.
  const kind = (Object.keys(kindWords) as HistoryKind[]).find((known) => known === one(query.kind));
  const status = (Object.keys(statusWords.run) as HistoryStatus[]).find((known) => known === one(query.status));
  const { data: items, response } = await serverApi((await cookies()).toString()).GET(
    "/teams/{teamId}/instances/{instanceId}/history",
    { params: { path: { teamId, instanceId }, query: { limit, offset, q: search, kind, status } } },
  );
  if (!items) throw new Error(`GET history answered ${response.status}`);

  return (
    <HistoryList
      teamId={teamId}
      rows={historyRows(items, { teamId, instance, now: await requestTime() })}
      total={totalOf(response)}
      backups={instance.supports.backups}
      searching={search !== undefined || kind !== undefined || status !== undefined}
    />
  );
}
