import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { card } from "./surface";

/**
 * A titled part of a form or of a record's settings, as a card. From `lg`, its title
 * (Emphasis) and a one- or two-line description take the left third and the fields the
 * right two thirds. Below `lg` the fields go under the title.
 *
 * Fields take their column's width, with their labels above, help text below and
 * errors under the field they belong to. Short related fields may sit two to a row.
 */
export function FormSection({
  title,
  description,
  wide = false,
  children,
}: {
  title: string;
  description?: ReactNode;
  /**
   * The fields go under the title, across the content width, for what two thirds
   * would squeeze: a side-by-side diff (DiffView). Use it for that only; fields
   * stay in two columns.
   */
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <SectionColumns title={title} description={description} wide={wide}>
      {children}
    </SectionColumns>
  );
}

/**
 * The layout FormSection and DangerZone share: a card, the title on
 * the left and the fields across the right two thirds. For the kit only; pages use
 * FormSection or DangerZone.
 *
 * The section is a size container, so one in a column narrower than 768px (the
 * invite page's) stacks even from `lg`.
 */
export function SectionColumns({
  title,
  description,
  danger = false,
  wide = false,
  children,
}: {
  title: string;
  description?: ReactNode;
  /** The danger zone's red title and border. */
  danger?: boolean;
  /** The title above the fields, and the fields across the full width (FormSection's `wide`). */
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      data-form-section
      data-form-section-wide={wide || undefined}
      data-danger-zone={danger || undefined}
      className={cn("@container p-6", card, danger && "border-destructive/40")}
    >
      <div className={cn("grid gap-x-8 gap-y-4", !wide && "lg:@3xl:grid-cols-3")}>
        <div data-form-section-heading className="flex flex-col gap-1">
          <h2 className={cn("text-emphasis font-semibold", danger && "text-destructive")}>{title}</h2>
          {description && <p className="text-muted-foreground">{description}</p>}
        </div>
        <div
          data-form-panel
          className={cn("flex min-w-0 flex-col gap-4", !wide && "lg:@3xl:col-span-2")}
        >
          {children}
        </div>
      </div>
    </section>
  );
}
