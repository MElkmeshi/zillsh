---
id: T-119
title: New instance keeps the first letter of its name
area: web
status: done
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

Done 2026-12-17, on `web/T-119-first-letter`.

**What changed:**

- **`useDirtyForm`:** its native listener now calls `startTransition(() => setDirty(...))`. A transition isn't rendered in the microtask between the form's listener and React's root listener: React gives it a Scheduler task. So React's onChange runs first and sets Name's state, and `dirty` follows in its own render. The hook's comment says why. `reset()`, `markSaved()` and `check()` stay urgent: they are called from React's own handlers, where the bug can't happen.
- **`e2e/helpers.ts`:** `createInstance` waits for hydration, fills the name once, then waits for the host name preview, with no retry. The wait is a new helper, `newInstanceHydrated(page)`, which waits for the sidebar's team switcher (`/^Team /`) to be enabled. It is disabled until the page hydrates, the same signal `team-setup.spec.ts` uses. A name typed before hydration would become the form's starting value and keep Create instance disabled.
- **`e2e/instances.spec.ts`:** a new last test, "New instance keeps every letter of a name typed a key at a time". It types `draft` with `pressSequentially`, expects the field to hold `draft` and Create instance to be enabled, then clicks Cancel. It creates nothing, so it can run again on the same stack.

**Decisions:**

- I used the standalone `startTransition` from React, not `useTransition`, so New instance's `pending` (Creating…) doesn't change.
- I added no Vitest test for the hook: jsdom can't reproduce the bug, and the browser test is the real check.
- The hydration wait checks the shell, not the form's own Suspense boundary. Nothing inside the form shows hydration: Create instance is disabled both before hydration and while nothing has changed.

**Checks, all run:**

1. Fast checks: `next typegen` then `tsc --noEmit` passed, eslint passed, and Vitest passed with 83 files and 464 tests. That includes every form that uses `useDirtyForm` and its Cancel tests.
2. The browser test catches the bug. On a fresh stack, with `main`'s `use-dirty-form.ts` in the working tree only (never committed), `--project instances --no-deps -g "New instance keeps every letter"` failed:
   ```
   Error: expect(locator).toHaveValue(expected) failed
   Locator:  getByRole('textbox', { name: 'Name', exact: true })
   Expected: "draft"
   Received: "raft"
   ```
   With the fix restored, the same command passed: 1 test in 1.7s.
3. On a fresh stack, `--project instances` (with `setup` and `chromium`) passed 30 tests in 6.8 minutes. Then, on the same stack with `--no-deps`, the other specs that use `createInstance` all passed: `monitor` 3 tests in 3.8 minutes, `production` 6 in 4.4 minutes, `tools` 4 in 3.7 minutes.

**Follow-up (proposed, not done):**

- `e2e/production.spec.ts`, about line 176 ("half fill New instance"), has the same retry around New instance's name and blames hydration too. This task's deliverables name only `helpers.ts`, so I left it as it is; it still passes. It could become `newInstanceHydrated(page)` and one `fill`.
