import { cookies } from "next/headers";
import { InstanceGeneral } from "@/components/instance-general";
import { DangerZone } from "@/components/kit/danger-zone";
import { RemoveInstanceDialog } from "@/components/remove-instance-dialog";
import { SettingsFile, type SettingsKind } from "@/components/settings-file";
import { serverApi } from "@/lib/api/client";
import { getTeam } from "@/lib/current-user";
import { getInstance, hasBackupStorage } from "@/lib/instance";
import { canChangeSettings, canRemoveInstance, canSwitchProduction } from "@/lib/roles";

/**
 * An instance's Settings tab, in sections: General (its name, server and
 * version; where its domains are; Production), Odoo configuration (odoo.conf),
 * Python requirements (requirements.txt, beside the repositories' own), then
 * the danger zone. The files' sections are forms of their own.
 */
export async function InstanceSettings({ teamId, instanceId }: { teamId: string; instanceId: string }) {
  const [team, instance, storage] = await Promise.all([
    getTeam(teamId),
    getInstance(teamId, instanceId),
    hasBackupStorage(teamId),
  ]);
  const hasDatabase = instance.currentUpdate !== null;
  const stopped = instance.status === "stopped";
  const client = serverApi((await cookies()).toString());
  const read = async (kind: SettingsKind) => {
    const { data, response } = await client.GET("/teams/{teamId}/instances/{instanceId}/settings/{kind}", {
      params: { path: { teamId, instanceId, kind } },
    });
    if (!data) throw new Error(`GET settings/${kind} answered ${response.status}`);
    return data;
  };
  const [odooConf, requirements] = await Promise.all([read("odoo-conf"), read("requirements")]);
  const file = {
    teamId,
    instance: { id: instance.id, name: instance.name, serverId: instance.serverId, production: instance.production },
    canEdit: canChangeSettings(team.role),
    hasDatabase,
    stopped,
  };

  return (
    <div className="flex flex-col">
      <InstanceGeneral
        teamId={teamId}
        instance={instance}
        canSwitchProduction={canSwitchProduction(team.role)}
        stopped={stopped}
      />
      <SettingsFile
        {...file}
        kind="odoo-conf"
        title="Odoo configuration"
        description="The instance's odoo.conf. Zillsh's lines come first and stay locked; the instance's own follow. Applying a change restarts Odoo."
        initial={odooConf}
      />
      <SettingsFile
        {...file}
        kind="requirements"
        title="Python requirements"
        description="Python packages the instance installs besides Odoo's and its repositories' own, as a requirements.txt. Applying a change installs them and restarts Odoo."
        initial={requirements}
      />
      {canRemoveInstance(team.role, instance.production) && (
        <DangerZone
          items={[
            {
              title: "Remove instance",
              description:
                "Deletes its site, repositories and updates, and its database and filestore unless kept. A final backup can go first, or its backups with it.",
              action: (
                <RemoveInstanceDialog
                  teamId={teamId}
                  instance={{ id: instance.id, name: instance.name, production: instance.production }}
                  hasDatabase={hasDatabase}
                  hasBackupStorage={storage}
                  trigger="Remove instance…"
                />
              ),
            },
          ]}
        />
      )}
    </div>
  );
}
