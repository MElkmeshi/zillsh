import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";
import { serverApi } from "@/lib/api/client";
import { FAILURE_TAIL, runFailure, type RunFailure } from "@/lib/run-failure";

/**
 * An instance of the team in the URL, with what its record shows, for server
 * components. Not found outside the team. Asked once per request, so the
 * record's layout and its tab share one call. Reads the request: call it behind
 * <Suspense>.
 */
export const getInstance = cache(async (teamId: string, instanceId: string) => {
  const { data, response } = await serverApi((await cookies()).toString()).GET(
    "/teams/{teamId}/instances/{instanceId}",
    { params: { path: { teamId, instanceId } } },
  );
  if (response.status === 400 || response.status === 404) notFound();
  if (!data) throw new Error(`GET instance answered ${response.status}`);
  return data;
});

/**
 * The team's backup storages, by name: where an instance's backups go (the one
 * it picked, else the default), a final backup before a removal included. Empty
 * when they can't be read. Asked once per request.
 */
export const getBackupStorages = cache(async (teamId: string) => {
  const { data } = await serverApi((await cookies()).toString()).GET("/teams/{teamId}/backup-storages", {
    params: { path: { teamId } },
  });
  return data ?? [];
});

/**
 * Where and why update `updateId` of an instance failed, from the end of its log
 * (the API gives no failed step or error of its own): one call for the log's
 * length, one for its last FAILURE_TAIL characters. For server components.
 */
export async function getUpdateFailure(teamId: string, instanceId: string, updateId: string): Promise<RunFailure> {
  const client = serverApi((await cookies()).toString());
  const read = (logOffset: number) =>
    client.GET("/teams/{teamId}/instances/{instanceId}/updates/{updateId}", {
      params: { path: { teamId, instanceId, updateId }, query: { logOffset } },
    });
  const end = (await read(2 ** 31)).data?.logLength ?? 0;
  const { data } = await read(Math.max(0, end - FAILURE_TAIL));
  return runFailure(data?.log ?? "");
}

/**
 * Where and why run `runId` on server `serverId` failed (an instance's domains
 * run), from the end of its log, as getUpdateFailure reads an update's. For
 * server components.
 */
export async function getRunFailure(teamId: string, serverId: string, runId: string): Promise<RunFailure> {
  const client = serverApi((await cookies()).toString());
  const read = (logOffset: number) =>
    client.GET("/teams/{teamId}/servers/{serverId}/runs/{runId}", {
      params: { path: { teamId, serverId, runId }, query: { logOffset } },
    });
  const end = (await read(2 ** 31)).data?.logLength ?? 0;
  const { data } = await read(Math.max(0, end - FAILURE_TAIL));
  return runFailure(data?.log ?? "");
}
