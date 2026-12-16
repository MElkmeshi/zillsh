import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { PageSkeleton, SectionSkeleton } from "./page-skeleton";

afterEach(cleanup);

const classes = (element: Element) => [element, ...element.querySelectorAll("*")].flatMap((el) => [...el.classList]);

test("PageSkeleton and SectionSkeleton take the page's full width", () => {
  for (const skeleton of [<PageSkeleton key="page" />, <SectionSkeleton key="section" />]) {
    const { container, unmount } = render(skeleton);
    const root = container.firstElementChild!;
    expect(root.getAttribute("aria-busy")).toBe("true");
    expect(root.classList.contains("w-full")).toBe(true);
    // Nothing caps its width; a line may only shrink to fit a narrow window (max-w-full).
    expect(classes(root).filter((name) => name.includes("max-w") && name !== "max-w-full")).toEqual([]);
    unmount();
  }
});

test("SectionSkeleton is a card of rows, as the page's content is", () => {
  const { container } = render(<SectionSkeleton />);
  expect([...container.firstElementChild!.classList]).toEqual(
    expect.arrayContaining(["rounded-lg", "border", "bg-card", "shadow-xs"]),
  );
});
