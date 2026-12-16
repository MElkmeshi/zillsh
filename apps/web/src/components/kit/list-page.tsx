import type { ReactNode } from "react";
import { PageHeader, type PageHeaderProps } from "./page-header";

/**
 * The List page template: the page header with its one-line description, then the list
 * toolbar, then the list's card, 16px apart. A list that filters in the browser renders
 * its own ListToolbar first in `children`, since the search and the rows share its state.
 */
export function ListPage({ header, children }: { header: PageHeaderProps; children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col gap-4 py-6">
      <PageHeader {...header} />
      {children}
    </div>
  );
}
