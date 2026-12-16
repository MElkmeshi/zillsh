import type { ReactNode } from "react";
import { FreshOnVisit } from "./fresh-on-visit";
import { PageHeader, type PageHeaderProps } from "./page-header";

/**
 * The Form page template (New team, New instance, Add server): the page header, then
 * the form's FormSections and its FormFooter in `children`, 16px apart.
 *
 * Its content starts fresh on every visit (FreshOnVisit): an add form is empty
 * each time someone comes to it, even after it was filled or used. Keep the
 * form's state in `children`, never in the component that renders FormPage,
 * which a new visit doesn't reset.
 */
export function FormPage({ header, children }: { header: PageHeaderProps; children?: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col gap-4 py-6">
      <PageHeader {...header} />
      <FreshOnVisit>{children}</FreshOnVisit>
    </div>
  );
}
