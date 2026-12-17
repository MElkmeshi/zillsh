import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { ConfirmDialog } from "./confirm-dialog";

afterEach(cleanup);

test("ConfirmDialog enables confirm only after the typed name matches", async () => {
  const onConfirm = vi.fn();
  render(
    <ConfirmDialog
      title="Delete Scratch?"
      description="Deletes the team with its memberships and invites."
      confirmLabel="Delete team"
      destructive
      typeToConfirm="Scratch"
      onConfirm={onConfirm}
      trigger="Delete team…"
    />,
  );
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Delete team…" })));

  expect(screen.getByRole("alertdialog", { name: "Delete Scratch?" })).toBeDefined();
  const confirm = screen.getByRole("button", { name: "Delete team" });
  const typed = screen.getByRole("textbox", { name: "Type Scratch to confirm" });
  expect(confirm).toHaveProperty("disabled", true);

  fireEvent.change(typed, { target: { value: "scratch" } });
  expect(confirm).toHaveProperty("disabled", true);
  fireEvent.change(typed, { target: { value: "Scratch" } });
  expect(confirm).toHaveProperty("disabled", false);
  expect(onConfirm).not.toHaveBeenCalled();

  await act(async () => fireEvent.click(confirm));
  expect(onConfirm).toHaveBeenCalledOnce();
  expect(screen.queryByRole("alertdialog")).toBeNull();
});

test("ConfirmDialog shows why the action failed and stays open; Cancel comes first", async () => {
  const onConfirm = vi.fn().mockRejectedValue(new Error("A team needs at least one owner"));
  render(
    <ConfirmDialog
      title="Leave Ops?"
      description="You lose access to its servers and instances."
      confirmLabel="Leave team"
      destructive
      onConfirm={onConfirm}
      trigger="Leave team…"
    />,
  );
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Leave team…" })));
  const dialog = screen.getByRole("alertdialog");
  const buttons = Array.from(dialog.querySelectorAll("button")).map((button) => button.textContent);
  expect(buttons).toEqual(["Cancel", "Leave team"]);
  expect(screen.queryByRole("textbox")).toBeNull();

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Leave team" })));
  expect(screen.getByRole("alert").textContent).toBe("A team needs at least one owner");
  expect(screen.getByRole("alertdialog")).toBeDefined();
});

test("ConfirmDialog shows its choices between the description and the typed name, wider", () => {
  render(
    <ConfirmDialog
      title="Remove shop?"
      description="Its site is deleted."
      confirmLabel="Remove shop"
      destructive
      typeToConfirm="shop"
      wide
      onConfirm={() => {}}
      open
    >
      <label>
        <input type="checkbox" /> Keep the database
      </label>
    </ConfirmDialog>,
  );
  const dialog = screen.getByRole("alertdialog", { name: "Remove shop?" });
  expect(dialog.className).toContain("sm:max-w-lg");
  const description = screen.getByText("Its site is deleted.");
  const choice = screen.getByRole("checkbox", { name: "Keep the database" });
  const typed = screen.getByRole("textbox", { name: "Type shop to confirm" });
  expect(description.compareDocumentPosition(choice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(choice.compareDocumentPosition(typed) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test("ConfirmDialog keeps its width with a long label, which wraps inside its button", () => {
  const label = "Remove shop, keep its database and filestore, delete its backups";
  render(<ConfirmDialog title="Remove shop?" description="Its site is deleted." confirmLabel={label} destructive wide onConfirm={() => {}} open />);
  const dialog = screen.getByRole("alertdialog", { name: "Remove shop?" });
  const classes = dialog.className.split(" ");
  // One column, never wider than the dialog; 512px from 640px, with no width of the
  // dialog's own left to outrank it (a data-size one did, and kept it at 384px).
  expect(classes).toEqual(expect.arrayContaining(["grid", "grid-cols-1", "max-w-xs", "sm:max-w-lg"]));
  expect(classes.filter((name) => name.includes("max-w") && !["max-w-xs", "sm:max-w-lg"].includes(name))).toEqual([
    "data-[size=sm]:sm:max-w-xs",
  ]);
  // The footer's buttons wrap their label and grow taller instead of wider.
  const confirm = screen.getByRole("button", { name: label });
  expect(confirm.getAttribute("data-slot")).toBe("button");
  const footer = confirm.closest("[data-slot=alert-dialog-footer]")!;
  expect(footer.className.split(" ")).toEqual(
    expect.arrayContaining([
      "*:data-[slot=button]:whitespace-normal",
      "*:data-[slot=button]:h-auto",
      "*:data-[slot=button]:min-h-9",
      "*:data-[slot=button]:shrink",
    ]),
  );
});

test("ConfirmDialog opens without a trigger when controlled, as from a menu item", async () => {
  const onOpenChange = vi.fn();
  render(
    <ConfirmDialog
      title="Delete web-1?"
      description="Zillsh forgets this server."
      confirmLabel="Delete server"
      destructive
      onConfirm={() => {}}
      open
      onOpenChange={onOpenChange}
    />,
  );
  expect(screen.getByRole("alertdialog", { name: "Delete web-1?" })).toBeDefined();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Cancel" })));
  expect(onOpenChange).toHaveBeenCalledWith(false);
});

test("ConfirmDialog keeps confirm disabled while `disabled`, as until a needed box is ticked", () => {
  const { rerender } = render(
    <ConfirmDialog
      title="Remove Folder?"
      description="Its backups go with it."
      confirmLabel="Remove storage"
      destructive
      disabled
      onConfirm={() => {}}
      open
    />,
  );
  expect(screen.getByRole("button", { name: "Remove storage" })).toHaveProperty("disabled", true);
  rerender(
    <ConfirmDialog
      title="Remove Folder?"
      description="Its backups go with it."
      confirmLabel="Remove storage"
      destructive
      onConfirm={() => {}}
      open
    />,
  );
  expect(screen.getByRole("button", { name: "Remove storage" })).toHaveProperty("disabled", false);
});
