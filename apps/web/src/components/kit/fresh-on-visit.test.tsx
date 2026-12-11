import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { FormPage } from "./form-page";
import { FreshOnVisit } from "./fresh-on-visit";

const router = vi.hoisted(() => ({ bfcacheId: "_b_1_" }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

afterEach(() => {
  cleanup();
  router.bfcacheId = "_b_1_";
});

function Draft() {
  const [typed, setTyped] = useState("");
  return (
    <>
      <input aria-label="Name" value={typed} onChange={(event) => setTyped(event.target.value)} />
      <input aria-label="Note" />
    </>
  );
}

test("FreshOnVisit keeps what was typed through a refresh, and starts anew on a fresh visit", () => {
  const { rerender } = render(
    <FreshOnVisit>
      <Draft />
    </FreshOnVisit>,
  );
  fireEvent.change(screen.getByRole("textbox", { name: "Name" }), { target: { value: "web-1" } });
  fireEvent.change(screen.getByRole("textbox", { name: "Note" }), { target: { value: "typed" } });

  // router.refresh() and Back keep the page's id: nothing is lost.
  rerender(
    <FreshOnVisit>
      <Draft />
    </FreshOnVisit>,
  );
  expect(screen.getByRole("textbox", { name: "Name" })).toHaveProperty("value", "web-1");

  // A link or router.push to the page gives it a new id: React state and the DOM start anew.
  router.bfcacheId = "_b_2_";
  rerender(
    <FreshOnVisit>
      <Draft />
    </FreshOnVisit>,
  );
  expect(screen.getByRole("textbox", { name: "Name" })).toHaveProperty("value", "");
  expect(screen.getByRole("textbox", { name: "Note" })).toHaveProperty("value", "");
});

test("FormPage starts its form anew on a fresh visit", () => {
  const page = () => (
    <FormPage bar={{ breadcrumb: [{ label: "Servers", href: "/s" }, { label: "Add server" }] }} title="Add server">
      <Draft />
    </FormPage>
  );
  const { rerender } = render(page());
  fireEvent.change(screen.getByRole("textbox", { name: "Name" }), { target: { value: "web-1" } });
  router.bfcacheId = "_b_2_";
  rerender(page());
  expect(screen.getByRole("textbox", { name: "Name" })).toHaveProperty("value", "");
  expect(screen.getByRole("heading", { name: "Add server" })).toBeDefined();
});
