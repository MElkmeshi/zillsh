import type { ReactNode } from "react";
import { PageHeader, type PageHeaderProps } from "./page-header";

/**
 * The Record page template: the page header with the record's pills, properties and
 * tabs (the overview first, Settings last), then the open tab. Use it in a layout, so
 * the header and tabs stay while the tabs' pages change. What it renders is stacked
 * 16px apart.
 */
export function RecordPage({ header, children }: { header: PageHeaderProps; children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col gap-4 py-6">
      <PageHeader {...header} />
      {children}
    </div>
  );
}
