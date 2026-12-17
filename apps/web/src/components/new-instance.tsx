"use client";

import { useRouter } from "next/navigation";
import { startTransition, useEffect, useId, useState, useTransition, type FormEvent } from "react";
import { AdminPasswordDialog } from "@/components/admin-password-dialog";
import { FormFooter } from "@/components/kit/form-footer";
import { FormSection } from "@/components/kit/form-section";
import { FormPage } from "@/components/kit/form-page";
import type { Crumb } from "@/components/kit/page-header";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldContent, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { useDirtyForm } from "@/hooks/use-dirty-form";
import { api } from "@/lib/api/client";
import type { components } from "@/lib/api/schema";
import { fieldErrors } from "@/lib/field-errors";
import { countries, odooLanguages } from "@/lib/odoo-locales";

type NewInstance = components["schemas"]["NewInstanceDto"];
type Created = components["schemas"]["CreatedInstanceDto"];
type OdooVersion = NewInstance["odooVersion"];

const odooVersions: OdooVersion[] = ["19.0", "18.0", "17.0", "16.0"];
const fields = ["name", "serverId", "odooVersion", "domain", "production", "language", "country", "demo"] as const;
type FieldName = (typeof fields)[number];
type Errors = { byField: Partial<Record<FieldName, string[]>>; form: string[] };

/** The domain a name gives: `<name>.<base domain>`, or nothing without a name or a base domain. */
export function domainOf(name: string, baseDomain: string | null): string {
  return name.trim() && baseDomain ? `${name.trim()}.${baseDomain}` : "";
}

/**
 * New instance: its name, server, Odoo version and domain, the Production
 * switch, and how Odoo creates the database. After Create instance, the
 * database's admin login, shown once; Continue opens the instance.
 *
 * Domain follows the name, as `<name>.<base domain>`, until someone types in
 * it; emptied, it follows again. While it holds what the name gives, no domain
 * is sent, and the API gives the instance that host name.
 */
export function NewInstanceForm({
  teamId,
  breadcrumb,
  servers,
  baseDomain,
}: {
  teamId: string;
  breadcrumb: Crumb[];
  /** The team's ready servers. */
  servers: { id: string; name: string }[];
  baseDomain: string | null;
}) {
  return (
    <FormPage
      header={{
        breadcrumb,
        description: "An Odoo instance on one of the team's servers, with a new database. Attach repositories once it exists.",
      }}
    >
      <NewInstanceFields teamId={teamId} servers={servers} baseDomain={baseDomain} />
    </FormPage>
  );
}

/** The form and the admin login's dialog; below FormPage, so each visit starts them anew. */
function NewInstanceFields({
  teamId,
  servers,
  baseDomain,
}: {
  teamId: string;
  servers: { id: string; name: string }[];
  baseDomain: string | null;
}) {
  const router = useRouter();
  const id = useId();
  const { formRef, dirty: fieldsDirty, reset, markSaved, check } = useDirtyForm();
  const [pending, startSubmit] = useTransition();
  const [name, setName] = useState("");
  const [domain, setDomain] = useState("");
  // Whether Domain follows the name: until someone types in it, and again once it is emptied.
  const [follows, setFollows] = useState(true);
  const [production, setProduction] = useState(false);
  const [demo, setDemo] = useState(false);
  const [errors, setErrors] = useState<Errors>({ byField: {}, form: [] });
  const [created, setCreated] = useState<Created>();
  const dirty = !created && (fieldsDirty || production || demo);

  // The name's input event compares the fields before Domain follows it: compare
  // again once it has, so a name typed and then erased leaves the form unchanged.
  // In a transition, as useDirtyForm's own listener, for the reason it gives.
  useEffect(() => startTransition(check), [domain, check]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const typedName = String(form.get("name")).trim();
    const typedDomain = String(form.get("domain")).trim();
    const body: NewInstance = {
      name: typedName,
      serverId: String(form.get("serverId")),
      odooVersion: form.get("odooVersion") as OdooVersion,
      // The domain the name gives is the API's own default: send only another.
      domain: typedDomain && typedDomain !== domainOf(typedName, baseDomain) ? typedDomain : undefined,
      production,
      language: String(form.get("language")),
      country: String(form.get("country")),
      demo,
    };
    setErrors({ byField: {}, form: [] });
    startSubmit(async () => {
      try {
        const { data, error, response } = await api.POST("/teams/{teamId}/instances", {
          params: { path: { teamId } },
          body,
        });
        if (response.ok && data) {
          markSaved();
          setCreated(data);
          return;
        }
        // A 409 names no field: the name, the host name, the base domain or the server.
        setErrors(
          fieldErrors(error, fields, (message) =>
            /with that name/.test(message)
              ? "name"
              : /host name|base domain/.test(message)
                ? body.domain
                  ? "domain"
                  : "name"
                : /^Server /.test(message)
                  ? "serverId"
                  : undefined,
          ),
        );
      } catch {
        setErrors({ byField: {}, form: ["The dashboard cannot be reached. Try again."] });
      }
    });
  }

  function cancel() {
    reset();
    router.push(`/teams/${teamId}/instances`);
  }

  /**
   * Opens the new instance with the form emptied, so Back shows neither the
   * password, which is shown once, nor a form for an instance that exists.
   */
  function continueToInstance() {
    if (!created) return;
    setCreated(undefined);
    setName("");
    setDomain("");
    setFollows(true);
    setProduction(false);
    setDemo(false);
    reset();
    router.push(`/teams/${teamId}/instances/${created.instance.id}`);
  }

  const error = (field: FieldName) => errors.byField[field]?.join(" ");
  const invalid = (field: FieldName) => (error(field) ? true : undefined);
  const describedBy = (field: FieldName, hint?: string) =>
    [hint, error(field) && `${id}-${field}-error`].filter(Boolean).join(" ") || undefined;
  const fieldError = (field: FieldName) =>
    error(field) && <FieldError id={`${id}-${field}-error`}>{error(field)}</FieldError>;

  return (
    <>
      <form method="post" ref={formRef} onSubmit={onSubmit} className="flex flex-col gap-4">
        {errors.form.length > 0 && (
          <Alert variant="destructive">
            <AlertDescription>{errors.form.join(" ")}</AlertDescription>
          </Alert>
        )}
        <FormSection title="Instance" description="Its name, server and Odoo version never change. Its domain can.">
          <Field data-invalid={invalid("name")}>
            <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
            <Input
              id={`${id}-name`}
              name="name"
              required
              maxLength={32}
              pattern="[a-z][a-z0-9\-]{0,30}[a-z0-9]"
              autoComplete="off"
              spellCheck={false}
              placeholder="shop"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (follows) setDomain(domainOf(event.target.value, baseDomain));
              }}
              aria-invalid={invalid("name")}
              aria-describedby={describedBy("name", `${id}-name-hint`)}
            />
            <FieldDescription id={`${id}-name-hint`}>
              2 to 32 lowercase letters, digits and -, starting with a letter.
            </FieldDescription>
            {fieldError("name")}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field data-invalid={invalid("serverId")}>
              <FieldLabel htmlFor={`${id}-server`}>Server</FieldLabel>
              <NativeSelect
                id={`${id}-server`}
                name="serverId"
                required
                aria-invalid={invalid("serverId")}
                aria-describedby={describedBy("serverId", `${id}-server-hint`)}
              >
                {servers.map((server) => (
                  <NativeSelectOption key={server.id} value={server.id}>
                    {server.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              <FieldDescription id={`${id}-server-hint`}>The team&apos;s ready servers.</FieldDescription>
              {fieldError("serverId")}
            </Field>
            <Field data-invalid={invalid("odooVersion")}>
              <FieldLabel htmlFor={`${id}-odoo`}>Odoo version</FieldLabel>
              <NativeSelect
                id={`${id}-odoo`}
                name="odooVersion"
                defaultValue="19.0"
                aria-invalid={invalid("odooVersion")}
                aria-describedby={describedBy("odooVersion")}
              >
                {odooVersions.map((version) => (
                  <NativeSelectOption key={version} value={version}>
                    {version}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              {fieldError("odooVersion")}
            </Field>
          </div>
          <Field data-invalid={invalid("domain")}>
            <FieldLabel htmlFor={`${id}-domain`}>Domain</FieldLabel>
            <Input
              id={`${id}-domain`}
              name="domain"
              required={!baseDomain}
              maxLength={253}
              autoComplete="off"
              spellCheck={false}
              // Emptied, it shows what it follows: the name's domain once a name is typed.
              placeholder={domainOf(name, baseDomain) || "shop.example.com"}
              className="font-mono"
              value={domain}
              onChange={(event) => {
                setDomain(event.target.value);
                setFollows(!event.target.value.trim());
              }}
              aria-invalid={invalid("domain")}
              aria-describedby={describedBy("domain", `${id}-domain-hint`)}
            />
            <FieldDescription id={`${id}-domain-hint`}>
              {baseDomain ? (
                <>
                  Filled from the name, as{" "}
                  <span className="font-mono">
                    {"<name>"}.{baseDomain}
                  </span>
                  . Change it to use another domain.
                </>
              ) : (
                "Enter a domain: this team has no base domain. An owner or admin can set one in Team settings."
              )}
            </FieldDescription>
            {fieldError("domain")}
          </Field>
        </FormSection>
        <FormSection title="Production" description="An owner can switch it later, from the instance's Settings.">
          <Field orientation="horizontal" data-invalid={invalid("production")}>
            <Switch
              id={`${id}-production`}
              checked={production}
              onCheckedChange={setProduction}
              aria-describedby={describedBy("production", `${id}-production-hint`)}
            />
            <FieldContent>
              <FieldLabel htmlFor={`${id}-production`}>Production</FieldLabel>
              <FieldDescription id={`${id}-production-hint`}>
                On: mail is sent, a backup runs daily and the stricter rules apply. Off: mail is caught and no backups
                are scheduled.
              </FieldDescription>
              {fieldError("production")}
            </FieldContent>
          </Field>
        </FormSection>
        <FormSection
          title="Database"
          description="Odoo creates it with only base installed. Install the rest from Odoo's Apps."
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field data-invalid={invalid("language")}>
              <FieldLabel htmlFor={`${id}-language`}>Language</FieldLabel>
              <NativeSelect
                id={`${id}-language`}
                name="language"
                defaultValue="en_US"
                aria-invalid={invalid("language")}
                aria-describedby={describedBy("language")}
              >
                {odooLanguages.map(([code, label]) => (
                  <NativeSelectOption key={code} value={code}>
                    {label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              {fieldError("language")}
            </Field>
            <Field data-invalid={invalid("country")}>
              <FieldLabel htmlFor={`${id}-country`}>Country</FieldLabel>
              <NativeSelect
                id={`${id}-country`}
                name="country"
                defaultValue=""
                aria-invalid={invalid("country")}
                aria-describedby={describedBy("country", `${id}-country-hint`)}
              >
                <NativeSelectOption value="">None</NativeSelectOption>
                {countries.map(([code, label]) => (
                  <NativeSelectOption key={code} value={code}>
                    {label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              <FieldDescription id={`${id}-country-hint`}>Optional: the main company&apos;s country.</FieldDescription>
              {fieldError("country")}
            </Field>
          </div>
          <Field orientation="horizontal" data-invalid={invalid("demo")}>
            <Checkbox
              id={`${id}-demo`}
              checked={demo}
              onCheckedChange={setDemo}
              aria-describedby={describedBy("demo", `${id}-demo-hint`)}
            />
            <FieldContent>
              <FieldLabel htmlFor={`${id}-demo`}>Demo data</FieldLabel>
              <FieldDescription id={`${id}-demo-hint`}>Load Odoo&apos;s demo data into the new database.</FieldDescription>
              {fieldError("demo")}
            </FieldContent>
          </Field>
        </FormSection>
        <FormFooter
          dirty={dirty}
          saving={pending}
          onCancel={cancel}
          submitLabel="Create instance"
          savingLabel="Creating…"
        />
      </form>
      <AdminPasswordDialog
        instanceName={created?.instance.name ?? ""}
        password={created?.adminPassword ?? null}
        onContinue={continueToInstance}
      />
    </>
  );
}
