import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { EditionPill, ProductionPill, RepositoryKindPill } from "./instance-pills";

afterEach(cleanup);

test("Production, Enterprise and Community are words in round tinted tags, 20px tall at Tag, never statuses", () => {
  render(
    <>
      <ProductionPill />
      <EditionPill edition="enterprise" />
      <EditionPill edition="community" />
    </>,
  );
  for (const word of ["Production", "Enterprise", "Community"]) {
    const tag = screen.getByText(word);
    expect(tag.className).toContain("rounded-full");
    expect(tag.className).toContain("h-5");
    expect(tag.className).toContain("text-tag");
    expect(tag.hasAttribute("data-status")).toBe(false);
    // Not a status pill: no Line around it, and no status glyph.
    expect(tag.className.split(" ")).not.toContain("border");
    expect(tag.querySelector("svg")).toBeNull();
  }
  expect(screen.getByText("Production").className).toContain("bg-tag-production-surface");
  expect(screen.getByText("Enterprise").className).toContain("bg-tag-enterprise-surface");
});

test("a repository's kind: Addons, or Enterprise in the edition's colour", () => {
  render(
    <>
      <RepositoryKindPill kind="addons" />
      <RepositoryKindPill kind="enterprise" />
    </>,
  );
  expect(screen.getByText("Addons").className).toContain("bg-status-neutral-surface");
  expect(screen.getByText("Enterprise").className).toContain("bg-tag-enterprise-surface");
});
