"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { ConfirmDialog } from "@/components/kit/confirm-dialog";
import { DangerZone } from "@/components/kit/danger-zone";
import { FormFooter, FormNote } from "@/components/kit/form-footer";
import { FormSection } from "@/components/kit/form-section";
import { domainBody, TeamDomainSection } from "@/components/team-domain";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useApiCall } from "@/hooks/use-api-call";
import { useDirtyForm } from "@/hooks/use-dirty-form";
import { api } from "@/lib/api/client";
import { orThrow } from "@/lib/api/error-message";
import type { components } from "@/lib/api/schema";

type Team = Pick<components["schemas"]["TeamDto"], "id" | "name" | "baseDomain" | "tls" | "tlsEmail">;

/**
 * The team's General tab: its name, the domain instances answer under and their
 * certificates, and deleting the team. Only owners change them; others see them.
 */
export function TeamGeneral({ team, canEdit }: { team: Team; canEdit: boolean }) {
  const router = useRouter();
  const id = useId();
  const { formRef, dirty, reset, markSaved } = useDirtyForm();
  const save = useApiCall();
  const [tls, setTls] = useState(team.tls);
  const [saved, setSaved] = useState(false);
  const params = { path: { teamId: team.id } };

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const body = { name: String(data.get("name")), ...domainBody(data, tls) };
    setSaved(false);
    save.run(
      () => api.PATCH("/teams/{teamId}", { params, body }),
      () => {
        markSaved();
        setSaved(true);
        router.refresh(); // the team switcher shows a new name
      },
    );
  }

  function cancel() {
    reset();
    setTls(team.tls);
  }

  return (
    <div className="flex flex-col">
      <form method="post" ref={formRef} onSubmit={onSubmit} className="flex flex-col">
        {save.error && (
          <Alert variant="destructive" className="mt-4">
            <AlertDescription>{save.error}</AlertDescription>
          </Alert>
        )}
        {saved && !dirty && (
          <Alert className="mt-4">
            <AlertDescription>Saved.</AlertDescription>
          </Alert>
        )}
        <FormSection title="Team">
          <Field>
            <FieldLabel htmlFor={`${id}-name`}>Team name</FieldLabel>
            <Input id={`${id}-name`} name="name" defaultValue={team.name} required maxLength={64} disabled={!canEdit} />
          </Field>
        </FormSection>
        <TeamDomainSection team={team} tls={tls} onTlsChange={setTls} disabled={!canEdit} />
        {canEdit ? (
          <FormFooter dirty={dirty} saving={save.pending} onCancel={cancel} />
        ) : (
          <FormNote>Only owners can change this team&apos;s settings.</FormNote>
        )}
      </form>

      {canEdit && (
        <DangerZone
          items={[
            {
              title: "Delete team",
              description:
                "Deletes the team with its memberships and invites. A team that still has servers or instances cannot be deleted.",
              action: (
                <ConfirmDialog
                  trigger="Delete team…"
                  title={`Delete ${team.name}?`}
                  description="Its memberships and invites go with it. This cannot be undone."
                  confirmLabel="Delete team"
                  destructive
                  typeToConfirm={team.name}
                  onConfirm={async () => {
                    await orThrow(api.DELETE("/teams/{teamId}", { params }));
                    router.replace("/");
                    router.refresh();
                  }}
                />
              ),
            },
          ]}
        />
      )}
    </div>
  );
}
