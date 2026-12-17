---
id: T-119
title: New instance keeps the first letter of its name
area: web
status: in_progress
depends_on: []
---

# T-119: New instance keeps the first letter of its name

## Goal

The owner, 2026-12-16, on v0.10.0: on New instance, the first letter typed into Name doesn't appear. It only enables Create instance; from the second letter on, typing works.

**The cause** (found by the coordinator):

- `useDirtyForm` (`hooks/use-dirty-form.ts`) listens to the form's native `input` event and calls `setDirty`.
- That listener is on the `<form>`, so it runs before React's own `onChange`, which React handles at its root, the document.
- An update from a native `input` event is urgent, so React renders it in the microtask that runs between the two listeners. Name is controlled (`value={name}`, for the host name's preview), and its state is still `""`, so that render puts `""` back into the field. React's `onChange` then reads `""`.
- From the second letter, `dirty` is already true, `setDirty(true)` renders nothing, and typing works.

**The tests hid it:** `e2e/helpers.ts` (about line 160) fills the name again until the host name's preview shows it, and blames hydration.

## Context

- `apps/web/src/hooks/use-dirty-form.ts`, and its comment on why it uses native events.
- `apps/web/src/components/new-instance.tsx`: the only form with a controlled text field inside a `useDirtyForm` form today. The others' fields are uncontrolled, but the fix belongs in the hook, so that a controlled field never loses a keystroke.
- `apps/web/src/components/kit/form-footer.tsx`: it reads `dirty`.
- `apps/web/e2e/helpers.ts`: the retry around New instance's name.
- **jsdom can't reproduce it.** Its events are dispatched from script, and no microtask runs between their listeners. The browser test is the real check.

## Deliverables

1. **`useDirtyForm`** updates `dirty` from its listener without rendering before React's own handlers: in a transition (`startTransition`), or another way that doesn't use a timer. Say in the hook's comment why.
2. **`e2e/helpers.ts`:** New instance's name is typed once, after the page is hydrated, with no retry. Keep a wait for hydration if one is needed, and say what it waits for.
3. **A browser test,** in the `instances` project where a ready server exists: on New instance, type a name a letter at a time (`pressSequentially`), and expect the field to hold the whole name and Create instance to be enabled. It must fail without the fix.
4. Vitest still passes for every form that uses `useDirtyForm`, Cancel's reset included.

## Acceptance criteria

1. **Fast checks:** `tsc`, lint and vitest pass.
2. **The browser test fails without the fix and passes with it.** Run it once on the old hook first, and quote the failure in Notes.
3. **The `instances` project passes,** and the specs that use the helper. The full suite isn't needed.

## Out of scope

- New team's retry in `newTeam` (T-117), which is about typing before hydration, not this.
- Any other change to the forms.

## Notes
