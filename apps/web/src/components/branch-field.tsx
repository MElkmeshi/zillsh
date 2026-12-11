"use client";

import { useCallback, useRef, useState, type ReactNode } from "react";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { apiErrorMessage } from "@/lib/api/error-message";
import type { components } from "@/lib/api/schema";

type Branches = components["schemas"]["BranchesDto"];
type Result = { data?: Branches; error?: unknown; response: Response };

/** What a repository's branch listing is at: not asked (or set aside), loading, listed, or failed with the API's message. */
export type BranchListing =
  | { state: "idle" }
  | { state: "loading" }
  | ({ state: "listed" } & Branches)
  | { state: "failed"; message: string };

/**
 * A repository's branches, as T-081's listings give them: `load` takes the
 * call (the URL's, before attaching, or the attached repository's) and returns
 * what it listed, or null. The latest call wins; `typeInstead` sets the list
 * aside, for a name it doesn't show.
 */
export function useBranchListing() {
  const [listing, setListing] = useState<BranchListing>({ state: "idle" });
  const latest = useRef(0);

  const load = useCallback(async (call: () => Promise<Result>): Promise<Branches | null> => {
    const mine = ++latest.current;
    setListing({ state: "loading" });
    try {
      const { data, error, response } = await call();
      if (mine !== latest.current) return null;
      if (response.ok && data) {
        setListing({ state: "listed", ...data });
        return data;
      }
      setListing({ state: "failed", message: apiErrorMessage(error) });
    } catch {
      if (mine === latest.current) setListing({ state: "failed", message: "The dashboard cannot be reached. Try again." });
    }
    return null;
  }, []);

  const clear = useCallback(() => {
    latest.current++;
    setListing({ state: "idle" });
  }, []);

  return { listing, load, clear, typeInstead: clear };
}

/** The branch to pick in a listing: `current` when listed, else the repository's default, else main, else the first. */
export function pickBranch({ branches, defaultBranch }: Branches, current?: string): string {
  if (current && branches.includes(current)) return current;
  if (defaultBranch && branches.includes(defaultBranch)) return defaultBranch;
  return branches.includes("main") ? "main" : (branches[0] ?? current ?? "");
}

/**
 * The Branch field: once the repository's branches are listed, a list of them;
 * otherwise a text field, under which the listing's message shows while it
 * loads or when it failed (typing a name always works). A branch the list lacks
 * (the saved one, gone from the repository) stays in it, marked. "Type a name
 * instead" sets the list aside.
 */
export function BranchField({
  id,
  listing,
  value,
  onChange,
  onTypeInstead,
  error,
  hint,
  help,
  readOnly = false,
}: {
  id: string;
  listing: BranchListing;
  value: string;
  onChange(branch: string): void;
  onTypeInstead(): void;
  /** The API's refusal of the branch, under the field. */
  error?: string;
  /** Under the text field, when nothing is listed or loading. */
  hint?: ReactNode;
  /** Under the field whatever it shows: what changing it does. */
  help?: ReactNode;
  readOnly?: boolean;
}) {
  const errorId = error ? `${id}-error` : undefined;
  const helpId = help ? `${id}-help` : undefined;
  const describedBy = (hintId?: string) => [hintId, helpId, errorId].filter(Boolean).join(" ") || undefined;
  const helpText = help && <FieldDescription id={helpId}>{help}</FieldDescription>;
  const fieldError = error && <FieldError id={errorId}>{error}</FieldError>;

  if (listing.state === "listed" && !readOnly) {
    const missing = value !== "" && !listing.branches.includes(value);
    const options = missing ? [value, ...listing.branches] : listing.branches;
    return (
      <Field data-invalid={error ? true : undefined}>
        <FieldLabel htmlFor={id}>Branch</FieldLabel>
        <NativeSelect
          id={id}
          className="w-full font-mono"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(`${id}-hint`)}
        >
          {options.map((branch) => (
            <NativeSelectOption key={branch} value={branch}>
              {branch === value && missing ? `${branch} (not in the repository)` : branch}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <FieldDescription id={`${id}-hint`}>
          {missing
            ? `${value} isn't one of the repository's branches. `
            : listing.truncated
              ? "The repository's first 500 branches, by name. "
              : ""}
          <button type="button" className="font-medium text-primary hover:underline" onClick={onTypeInstead}>
            Type a name instead
          </button>
        </FieldDescription>
        {helpText}
        {fieldError}
      </Field>
    );
  }

  const note =
    listing.state === "loading" ? "Loading the repository's branches…" : listing.state === "failed" ? listing.message : hint;
  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={id}>Branch</FieldLabel>
      <Input
        id={id}
        required
        autoComplete="off"
        spellCheck={false}
        className="font-mono"
        value={value}
        readOnly={readOnly}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(note ? `${id}-hint` : undefined)}
      />
      {note && (
        <FieldDescription id={`${id}-hint`} aria-live="polite">
          {note}
        </FieldDescription>
      )}
      {helpText}
      {fieldError}
    </Field>
  );
}
