import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { DashboardBuild } from "@/lib/about";
import { serverApi } from "@/lib/api/client";
import { getTeam } from "@/lib/current-user";

/**
 * The About page's facts, for server components: the API's GET /about, with the
 * team's counts in a team (another team is not found), and the dashboard's own build.
 */
export async function loadAbout(teamId?: string) {
  if (teamId) await getTeam(teamId);
  const [{ data, response }, dashboard] = await Promise.all([
    serverApi((await cookies()).toString()).GET("/about", { params: { query: { teamId } } }),
    dashboardBuild(),
  ]);
  if (response.status === 401) redirect("/login");
  if (!data) throw new Error(`GET /about answered ${response.status}`);
  return { about: data, dashboard };
}

/**
 * The dashboard's build-info.json, which scripts/build-info.mjs writes beside its
 * .next/ at build and when next dev starts: Zillsh's license and the packages the
 * dashboard ships. Null when there is none.
 */
async function dashboardBuild(): Promise<DashboardBuild | null> {
  try {
    const info = JSON.parse(await readFile(join(process.cwd(), "build-info.json"), "utf8")) as Partial<DashboardBuild>;
    return {
      license: typeof info.license === "string" ? info.license : "",
      packages: (Array.isArray(info.packages) ? info.packages : []).map(({ name, version, license }) => ({
        name,
        version,
        license,
      })),
    };
  } catch {
    return null;
  }
}
