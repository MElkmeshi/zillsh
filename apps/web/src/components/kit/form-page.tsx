import type { ReactNode } from "react";
import { FreshOnVisit } from "./fresh-on-visit";
import { PageBar, type PageBarProps } from "./page-bar";
import { PageIntro } from "./page-intro";

/**
 * The Form page template (New team, New instance, Add server): the page bar,
 * a short intro with the page's heading, then the form's FormSections and its
 * FormFooter in `children`.
 *
 * Its content starts fresh on every visit (FreshOnVisit): an add form is empty
 * each time someone comes to it, even after it was filled or used. Keep the
 * form's state in `children`, never in the component that renders FormPage,
 * which a new visit doesn't reset.
 */
export function FormPage({
  bar,
  title,
  description,
  children,
}: {
  bar: PageBarProps;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-1 flex-col">
      <PageBar {...bar} heading={false} />
      <FreshOnVisit>
        <PageIntro title={title} description={description} />
        {children}
      </FreshOnVisit>
    </div>
  );
}
