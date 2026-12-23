import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { FormSection } from "@/components/kit/form-section";
import { FormPage } from "@/components/kit/form-page";
import { PageSkeleton } from "@/components/kit/page-skeleton";
import { NewInstanceForm } from "@/components/new-instance";
import { serverApi } from "@/lib/api/client";
import { backupGroups } from "@/lib/backups";
import { getTeam } from "@/lib/current-user";
import { totalOf } from "@/lib/paging";
import { canManageInstances } from "@/lib/roles";

export const metadata: Metadata = { title: "New instance" };

type Props = Pick<PageProps<"/teams/[teamId]/instances/new">, "params" | "searchParams">;

export default function NewInstancePage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <New params={params} searchParams={searchParams} />
    </Suspense>
  );
}

/** The most backups the picker lists: the newest, ten of the API's pages. */
const PICKER_LIMIT = 1000;
const PAGE = 100;

/**
 * The team's successful backups, newest first, removed instances' included: the
 * ones a new instance can start from (decision 0015, point 8).
 */
async function successfulBackups(cookie: string, teamId: string) {
  const api = serverApi(cookie);
  const page = (offset: number) =>
    api.GET("/teams/{teamId}/backups", {
      params: { path: { teamId }, query: { status: "success", limit: PAGE, offset } },
    });
  const first = await page(0);
  const total = Math.min(totalOf(first.response), PICKER_LIMIT);
  const offsets = [];
  for (let offset = PAGE; offset < total; offset += PAGE) offsets.push(offset);
  const rest = await Promise.all(offsets.map(page));
  return [first, ...rest].flatMap(({ data }) => data ?? []);
}

async function New({ params, searchParams }: Props) {
  const [{ teamId }, query] = await Promise.all([params, searchParams]);
  const team = await getTeam(teamId);
  const breadcrumb = [{ label: "Instances", href: `/teams/${team.id}/instances` }, { label: "New instance" }];
  if (!canManageInstances(team.role)) {
    return (
      <FormPage header={{ breadcrumb, description: "Only owners and admins can create instances." }} />
    );
  }
  const cookie = (await cookies()).toString();
  // The select offers every ready server: an instance can only be created on one.
  const [{ data: servers = [] }, backups] = await Promise.all([
    serverApi(cookie).GET("/teams/{teamId}/servers", {
      params: { path: { teamId: team.id }, query: { status: "ready", limit: 100 } },
    }),
    successfulBackups(cookie, team.id),
  ]);
  if (servers.length === 0) {
    return (
      <FormPage header={{ breadcrumb }}>
        <FormSection title="A ready server first">
          <p>
            An instance runs on one of the team&apos;s servers, once Zillsh has bootstrapped it.{" "}
            <Link href={`/teams/${team.id}/servers`} className="font-medium text-primary hover:underline">
              Add or bootstrap a server
            </Link>{" "}
            first.
          </p>
        </FormSection>
      </FormPage>
    );
  }
  // A backup's "New instance from this backup…" opens the form with it chosen.
  const asked = Array.isArray(query.backup) ? query.backup[0] : query.backup;
  return (
    <NewInstanceForm
      teamId={team.id}
      breadcrumb={breadcrumb}
      servers={servers.map(({ id, name, kind }) => ({ id, name, kind }))}
      baseDomain={team.baseDomain}
      backups={backupGroups(backups)}
      backupId={backups.some((backup) => backup.id === asked) ? asked : undefined}
    />
  );
}
