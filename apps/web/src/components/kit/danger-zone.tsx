import type { ReactNode } from "react";
import { SectionColumns } from "./form-section";

/**
 * The last card of a record's settings, red-bordered and laid out like a
 * FormSection: "Danger zone" on the left, and on the right each destructive action
 * and what it does.
 * Its `action` is usually a ConfirmDialog whose trigger is the action's label;
 * the same dialog the record's "⋯" menu opens.
 */
export function DangerZone({
  items,
}: {
  items: { title: string; description: ReactNode; action: ReactNode }[];
}) {
  return (
    <SectionColumns title="Danger zone" danger>
      {items.map((item) => (
        <div key={item.title} className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-[1_1_360px] flex-col gap-0.5">
            <span className="font-medium">{item.title}</span>
            <span className="text-muted-foreground">{item.description}</span>
          </div>
          {item.action}
        </div>
      ))}
    </SectionColumns>
  );
}
