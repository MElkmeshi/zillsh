"use client";

import { useRouter } from "next/navigation";
import { Fragment, type ReactNode } from "react";

/**
 * Mounts its content anew on every visit: a link, `router.push` or `router.replace`
 * brings it back empty, without what was typed or shown in it before. Back and
 * Forward bring it back as it was, as they do every page.
 *
 * Next.js keeps the last pages visited with their state (Cache Components keeps
 * them in React's Activity): a list's search and a settings draft want that, an add
 * form doesn't. The key is `useRouter().bfcacheId`, the page's id, which changes only
 * on such a fresh visit, not on `router.refresh()` (Next.js's "Preserving UI state").
 * FormPage puts its content in one, so keep a form's state below FormPage.
 */
export function FreshOnVisit({ children }: { children: ReactNode }) {
  const { bfcacheId } = useRouter();
  return <Fragment key={bfcacheId}>{children}</Fragment>;
}
