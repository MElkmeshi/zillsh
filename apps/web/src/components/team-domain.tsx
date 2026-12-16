"use client";

import { useId } from "react";
import { FormSection } from "@/components/kit/form-section";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import type { components } from "@/lib/api/schema";

type Domain = Pick<components["schemas"]["TeamDto"], "baseDomain" | "tls" | "tlsEmail">;
export type Tls = Domain["tls"];

/** A new team's: no base domain, no certificates. */
export const NO_DOMAIN: Domain = { baseDomain: null, tls: "none", tlsEmail: null };

/**
 * The team's "Domain and certificates" section, on Settings → General and New team:
 * the base domain, the certificates, and Let's Encrypt's email, shown only with
 * Let's Encrypt. `tls` is the form's, so its Cancel can put it back.
 */
export function TeamDomainSection({
  team,
  tls,
  onTlsChange,
  disabled = false,
}: {
  /** What the fields start with. */
  team: Domain;
  tls: Tls;
  onTlsChange(tls: Tls): void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <FormSection
      title="Domain and certificates"
      description={
        <>
          Each instance answers at &lt;name&gt;.&lt;base domain&gt;, unless it has a domain of its own. Those names
          must resolve to the server the instance runs on, for example through a wildcard DNS record.
        </>
      }
    >
      <Field>
        <FieldLabel htmlFor={`${id}-domain`}>Base domain</FieldLabel>
        <Input
          id={`${id}-domain`}
          name="baseDomain"
          defaultValue={team.baseDomain ?? ""}
          placeholder="zill.example.com"
          // Once set, it can change but not go away again (the API keeps it).
          required={team.baseDomain !== null}
          disabled={disabled}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-tls`}>Certificates</FieldLabel>
        <NativeSelect
          id={`${id}-tls`}
          defaultValue={team.tls}
          onChange={(event) => onTlsChange(event.target.value as Tls)}
          disabled={disabled}
        >
          <NativeSelectOption value="none">None: plain HTTP</NativeSelectOption>
          <NativeSelectOption value="letsencrypt">Let&apos;s Encrypt</NativeSelectOption>
        </NativeSelect>
      </Field>
      {tls === "letsencrypt" && (
        <Field>
          <FieldLabel htmlFor={`${id}-email`}>Let&apos;s Encrypt email</FieldLabel>
          <Input
            id={`${id}-email`}
            name="tlsEmail"
            type="email"
            defaultValue={team.tlsEmail ?? ""}
            required
            disabled={disabled}
            aria-describedby={`${id}-email-hint`}
          />
          <FieldDescription id={`${id}-email-hint`}>
            Let&apos;s Encrypt writes here about expiring certificates.
          </FieldDescription>
        </Field>
      )}
    </FormSection>
  );
}

/** The section's part of a request body. Without a base domain there is nothing to certify yet. */
export function domainBody(data: FormData, tls: Tls) {
  const baseDomain = String(data.get("baseDomain") ?? "").trim();
  if (!baseDomain) return {};
  return { baseDomain, tls, ...(tls === "letsencrypt" && { tlsEmail: String(data.get("tlsEmail")) }) };
}
