---
id: T-120
title: New instance's domain filled from its name, a taller top bar, and the remove dialog's overflow
area: web
status: in_progress
depends_on: []
---

# T-120: New instance's domain filled from its name, a taller top bar, and the remove dialog's overflow

## Goal

The owner, 2026-12-17, on v0.11.0 on their own server, with screenshots. Three fixes:

1. **New instance's Domain fills itself from the name.** Today, typing a name shows "Host name: test.zill.sh" under Name, and Domain stays empty ("Optional. Leave empty for `<name>.zill.sh`"). The owner wants Domain filled with `<name>.<base domain>` as the name is typed. Someone who wants another domain edits it; otherwise it is the instance's host name.
2. **The top bar is taller, like Cloudflare's.** Ours is 44px, Cloudflare's about 58px.
3. **The remove dialog overflows.** On an instance's Settings, Remove instance… opens a dialog whose content runs past its right edge. The long button ("Remove test, keep its database and filestore, delete its backups") sets the width: the description, the field and the button stick out of the box, over the page behind.

## Decisions (the coordinator's calls, open to the owner's change)

1. **The domain follows the name until someone edits it.**
   - As the name is typed, Domain shows `<name>.<base domain>`.
   - Once someone types in Domain, it stops following. Emptying it again makes it follow again.
   - The "Host name: …" line under Name goes: Domain shows it now.
   - **The API is unchanged.** While Domain holds exactly what the name gives, the form sends no `domain`, as today when it is empty. It sends one only when someone changed it.
   - **A team with no base domain:** Domain stays empty, nothing fills it, and its hint says to enter one, as today's host name line does.
   - Domain's description says it comes from the name and can be changed, in the kit's voice.
2. **The top bar and the team switcher's row are 58px,** Kumo's and Cloudflare's height, so the Line under them still runs straight across. The search field grows to 36px, the kit's control height; Live, the bell and the avatar keep their sizes. Below 1024px the menu button sits in the same 58px row. This amends [decision 0013](../decisions/0013-cloudflare-style-dashboard.md), which kept the top bar at 44px.
3. **A dialog's content never overflows it:** a long button label wraps inside the dialog rather than widening it. Fix it in the kit (`ConfirmDialog`, or the dialog and button styles it uses), so every dialog with a long label is fixed, not just this one.

## Context

- **New instance:**
  - `apps/web/src/components/new-instance.tsx`: `hostNameOf()`, the Name field and its host name line, the Domain field, and `onSubmit`, which sends `domain` when the field isn't empty.
  - `new-instance.test.tsx`.
- **The top bar:**
  - `apps/web/src/components/top-bar.tsx` (`h-11`).
  - `app-sidebar.tsx`: the switcher's row, `h-11`, "as tall as the top bar beside it".
  - The mobile menu button, and anything else sized to 44px for the bar: grep for it.
  - `e2e/layout.spec.ts`: `barHeight = 44`.
  - `apps/web/AGENTS.md` (Page layout: the shell) and [the M26 spec](../superpowers/specs/2026-12-16-cloudflare-style-dashboard-design.md) say 44px. Update apps/web/AGENTS.md; the spec and decision 0013 are the coordinator's.
- **The dialog:**
  - `apps/web/src/components/remove-instance-dialog.tsx` builds the long label (`removalLabel`).
  - `apps/web/src/components/kit/confirm-dialog.tsx` (`sm:max-w-md`, or `sm:max-w-lg` when wide).
  - `components/ui/alert-dialog.tsx` and `components/ui/button.tsx`: the button is `whitespace-nowrap shrink-0`, and the dialog is a grid. Its column takes the button's full width, so everything follows it out of the box.
- **The browser tests that read what changes:**
  - `e2e/helpers.ts`'s `createInstance` waits for "Host name: `<name>`.zill.test". It should wait for Domain's value instead.
  - `e2e/instances.spec.ts`'s T-119 test types a name a key at a time. Check that it still holds.
  - Any spec that reads the host name line, or fills Domain.

## Deliverables

1. **New instance,** as decision 1 says.
   - Vitest: Domain follows the name; once edited it stops; emptied it follows again; an untouched Domain sends no `domain`, an edited one sends it; a team with no base domain fills nothing.
2. **The top bar and switcher row at 58px,** as decision 2 says. `layout.spec.ts` checks 58. Update apps/web/AGENTS.md.
3. **Dialogs fit their content** in the kit, as decision 3 says. A Vitest or a browser check: the remove dialog with its longest label fits inside the dialog at 1440 and at 390.
4. **The browser helpers and specs** follow the new New instance.
5. **Screenshots** in `test-results/T-120/`, light and dark:
   - New instance with a name typed and Domain filled, at 1440
   - an instance's Overview with the new top bar, at 1440 and 768
   - the remove dialog with its longest label, at 1440 and 390

## Acceptance criteria

1. **Fast checks:** `tsc`, lint and vitest pass.
2. **The full browser suite passes once,** from a fresh stack, since the top bar is on every page and `layout` checks every page.
3. **The screenshots exist,** and you have looked at them: nothing overflows, and the top bar's Line meets the switcher row's.

## Out of scope

- Any change to the API, or to how the host name is decided.
- Other parts of Cloudflare's top bar (Ask AI, Support).

## Notes
