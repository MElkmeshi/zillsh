"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { FormFooter } from "@/components/kit/form-footer";
import { FormSection } from "@/components/kit/form-section";
import { FormPage } from "@/components/kit/form-page";
import { domainBody, NO_DOMAIN, TeamDomainSection, type Tls } from "@/components/team-domain";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useApiCall } from "@/hooks/use-api-call";
import { useDirtyForm } from "@/hooks/use-dirty-form";
import { api } from "@/lib/api/client";

/**
 * Step 1 of a new team: its name, and its domain and certificates, created in one
 * request, owned by the user. Then step 2 (TeamSetup) opens. `first` for someone
 * in no team yet.
 */
export function NewTeam({ first = false }: { first?: boolean }) {
  return (
    <FormPage
      header={{
        breadcrumb: [{ label: "Teams", href: "/teams" }, { label: "New team" }],
        title: first ? "Create your first team" : "New team",
        description: first
          ? "Servers and instances belong to a team. Next, you can invite others to it."
          : "You become its owner. Next, you can invite others to it.",
      }}
    >
      <NewTeamForm />
    </FormPage>
  );
}

/** The form; below FormPage, so each visit starts it anew. */
function NewTeamForm() {
  const router = useRouter();
  const id = useId();
  const { formRef, dirty } = useDirtyForm();
  const { pending, error, run } = useApiCall();
  const [tls, setTls] = useState<Tls>(NO_DOMAIN.tls);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const body = { name: String(data.get("name")), ...domainBody(data, tls) };
    run(
      () => api.POST("/teams", { body }),
      (team) => {
        router.push(`/teams/${team.id}/setup`);
        router.refresh(); // the team switcher lists the new team
      },
    );
  }

  return (
    <form method="post" ref={formRef} onSubmit={onSubmit} className="flex flex-col gap-4">
      <FormSection title="The team" description="Its servers, instances and members are its own.">
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <Field>
          <FieldLabel htmlFor={`${id}-name`}>Team name</FieldLabel>
          <Input id={`${id}-name`} name="name" required maxLength={64} />
        </Field>
      </FormSection>
      <TeamDomainSection team={NO_DOMAIN} tls={tls} onTlsChange={setTls} />
      <FormFooter
        dirty={dirty}
        saving={pending}
        onCancel={() => router.push("/teams")}
        submitLabel="Create team"
        savingLabel="Creating…"
      />
    </form>
  );
}
