---
id: T-097
title: The primary color is green, #13704c
area: web
status: done
depends_on: [T-094]
---

# T-097: The primary color is green, #13704c

## Goal

The owner (2026-12-14): Zillsh's primary color becomes green **#13704c**, in place of indigo #4338CA (`rgb(67, 56, 202)`). It goes everywhere the dashboard uses its one accent, in light and dark: buttons, links, focus rings, the current item's marker, and the Zillsh mark.

## Context

- **`apps/web/src/app/globals.css`:**
  - Light: `--primary` and `--ring` are `#4338ca`. `--primary-foreground` is white.
  - Dark: `--primary` is `#8b93f8`, with `--primary-foreground` `#111318`.
  - The comment above `:root` names indigo as the one accent.
- **The mark and the browser icons:** `components/kit/zillsh-mark.tsx` (the white "Z" on indigo), `app/icon.tsx` and `app/apple-icon.tsx`.
- **Comments and tests that say "indigo":**
  - `app-sidebar.tsx` (line 230) and `app-sidebar.test.tsx` (line 94)
  - `ui/command.tsx` (line 170)
- **The design:** [decision 0007](../decisions/0007-compact-dashboard.md) and `docs/superpowers/specs/2026-12-11-compact-dashboard-design.md`, which name indigo.
- **A clash to watch:** `--status-good-text` is `#067647` and `--status-good` is `#0aac23`, both greens close to the new primary.
  - Statuses already show a glyph and a word, never color alone (apps/web/AGENTS.md).
  - Still, a green link or button beside a green "good" status may read as one more status.
- **The contrast:** #13704c against white is about 6.1:1, so white text on it and it as text on Paper both pass AA.

## Deliverables

1. **Light theme:**
   - `--primary` and `--ring` are `#13704c`.
   - `--primary-foreground` stays white.
2. **Dark theme:**
   - A lighter green takes the place of `#8b93f8`: the same hue family as #13704c.
   - It meets 4.5:1 as text on the dark Paper and Rail, and with its `--primary-foreground`.
   - Pick it and record the contrast figures in Notes.
3. **The Zillsh mark and both browser icons** are the white "Z" on #13704c.
4. **No indigo is left** in the dashboard: its colors, comments and tests. `grep -rni 'indigo\|4338ca\|8b93f8' apps/web/src` finds nothing.
5. **The docs say green:**
   - the comment in `globals.css`
   - the compact design spec's color section
   - one line in decision 0007's record, noting the owner's change of 2026-12-14
6. **The clash with "good":**
   - Look at every page where the primary color sits near a good status: the Overview, the Instances list, an instance's header, Servers and the bell.
   - Say in Notes whether they still read apart, with screenshots.
   - **Don't change the status or chart colors.** If they clash, propose a change in Notes for the owner to decide.

## Acceptance criteria

1. **Fast checks:** `tsc`, eslint and vitest pass.
2. **Grep:** the check in deliverable 4 finds nothing.
3. **The `layout` browser project** passes once.
4. **Screenshots** in `test-results/T-097/`, light and dark at 1440 wide:
   - the Overview
   - the Instances list
   - an instance's page
   - a form (New instance)
   - the command menu open
   - the login page

## Out of scope

- **The zill.sh website.** It isn't in this repository.
- **The status and chart colors.** Changes are only proposed.

## Notes

**Done, 2026-12-14.**

### The colors

- **Light:** `--primary` and `--ring` are `#13704c`; `--primary-foreground` stays `#ffffff`.
- **Dark:** `--primary` and `--ring` are **`#4db586`**, with `--primary-foreground` `#111318` as before.
  - It is #13704c's hue in OKLCH (161.3° against 161.2°), at the old dark indigo's lightness (L 0.70, as #8b93f8 was), with chroma 0.12 (#13704c's is 0.10).
  - A darker step (#46af80, 6.8:1) would also pass. #4db586 sits further from black while staying 12.9 ΔE (OKLab ×100) from the dark "good" word, #75e0a7.
- **Contrast,** WCAG 2 relative luminance, computed with node in the dev container (the script is not committed):

  | Pair | Ratio |
  |---|---|
  | `#13704c` with white (its foreground; also as text on Paper) | 6.09:1 |
  | `#13704c` as text on Rail `#f5f6f8` / Hover `#f0f1f4` / Selected `#eef0ff` | 5.63 / 5.39 / 5.38 |
  | `#4db586` with `#111318` (its foreground, which is also dark Paper) | 7.32:1 |
  | `#4db586` as text on dark Rail `#0c0e12` / Hover `#1a1d24` / Selected `#1e2140` | 7.61 / 6.64 / 6.14 |
  | Before: `#4338ca` with white; `#8b93f8` with `#111318`; `#8b93f8` on dark Rail | 7.90 / 6.75 / 7.02 |

### The mark and the icons

- **No code change:** they already follow the tokens.
  - `app/icon.tsx` and `app/apple-icon.tsx` read `:root`'s `--primary` and `--primary-foreground` (`lib/brand-mark.tsx`), so they are the white "Z" on #13704c. `brand-mark.test.ts` passes.
  - `ZillshMark` draws `fill-primary` and `stroke-primary-foreground`. So it is the white "Z" on #13704c in the light theme, and in the dark one a #111318 "Z" on #4db586, as it was with indigo. Its comment says so.
- **Decision:** I read deliverable 3 as the light theme's mark, since the mark followed the theme before.
  - To keep the white "Z" on #13704c in the dark theme too would need a token of its own.
  - That green on the dark Rail is only 3.17:1, which is enough for a graphic (3:1) but dimmer than the rest of the dark theme.

### Docs

- `globals.css`: the comment above `:root` names green, with the contrast figures. The focus ring's comment also says green.
- The compact spec's color section:
  - the table row is now Green `#13704C` / `#4DB586`
  - a dated line records the change
  - "Green appears only:"
- **Beyond the color section:** two lines of the same spec's shell section also said indigo, the mark's "indigo Z" and the "2px indigo marker". I changed them so the spec doesn't contradict itself.
- **Left as they were:**
  - The spec's "The owner's answers (2026-12-11)" and decision 0007's point 2 still say indigo. They record what was said that day.
  - The older task files and the 2026-12-08 spec and plan, which are history.
- **Decision 0007:** one dated line after point 6.

### Checks

- **Fast checks:**
  - `next typegen` and `tsc --noEmit`: clean.
  - `eslint`: clean.
  - `vitest`: 82 files, 441 tests passed.
- **Grep:** `grep -rni 'indigo\|4338ca\|8b93f8' apps/web/src` prints nothing (exit 1).
- **The `layout` project,** from a fresh stack (`down -v`, then up), with its dependencies: **70 passed, 1 skipped, in 26.1 min.**
  - The skipped one is about.spec.ts's screenshots, which skips without `ZILL_E2E_SCREENSHOTS`.
- **Screenshots:**
  - `e2e/screenshots.spec.ts` gains one test, "the login page, light and dark, at 1440". It runs logged out (`test.use` with an empty state, as auth.spec.ts does).
  - Run on the same stack: `ZILL_E2E_SCREENSHOTS=T-097 … --project screenshots --no-deps -g "every page|login page"`, 2 passed.
  - 90 files in `apps/web/test-results/T-097/`. The ones asked for, each `-light` and `-dark`:
    - `overview-1440`
    - `instances-as-a-list-1440`
    - `instance-overview-1440`
    - `new-instance-1440`
    - `command-menu-1440`
    - `login-1440`
  - For the clash: `servers-1440`, `notifications-open-1440` and `instance-logs-1440`.

### The clash with "good" (for the owner; nothing changed)

**In the light theme, the primary and the good status word are the same color.** `#13704c` against `--status-good-text` `#067647` is ΔE 2.3, about one just-noticeable difference.

- **Where they meet:**
  - **Instance page** (`instance-overview-1440-light`): "Running" in the header sits above the URL link. In Last update, "Succeeded" and "View update" sit on one line.
  - **Overview:** "Nothing needs attention" sits beside Recent activity's "View all".
  - Only the status glyph and the position tell them apart. A link beside a status reads as one more status.
- **In the dark theme** they read apart, by lightness only: `#4db586` against `#75e0a7` is ΔE 12.9.
- **No clash** on the Instances list, Servers or the bell.
  - The primary there is only the page's button and the sidebar marker, which read as controls.
  - The bell uses no primary.

**Proposals, for the owner to choose:**

1. **The good word in Ink, its glyph still green** (my recommendation). "Good" is the normal state, so only what needs attention keeps a colored word, as the Overview's note line already does ("colored only when bad").
   - It ends the clash whatever the accent is.
   - It changes decision 0007's point 5 ("each word keeps today's color") for good only. Ink is 17.4:1 on Paper.
2. **Text links underlined at rest** (`decoration-primary/40`), so a link never reads as a status word. No token changes.
3. **Not recommended:** a yellower `--status-good-text`, on the glyph's hue (144°): light `#2b752d` (5.70:1 on white, 5.27 on Rail, 5.40 on its surface), dark `#88e086` (11.55:1 on Paper).
   - It only moves the light pair from ΔE 2.3 to 4.7, still close.

### Other effects of the change (proposals, not made)

- **Selected is still indigo-tinted:**
  - The values: light `#eef0ff` (hue 280°), dark `#1e2140` (hue 277°).
  - Where it shows: under the green marker in the sidebar and the command menu, and behind the avatar, the view switch and the bell's unread items. In the dark theme it reads as a second accent (`command-menu-1440-dark`).
  - **Proposal:** the same lightness on the green hue, light `#e7f6ed` and dark `#16291f`. Each was checked:
    - Ink: 15.59 light, 12.72 dark
    - Ink 2: 5.55 light, 5.90 dark
    - the primary: 5.45 light, 6.03 dark
  - Or the neutral Hover.
- **The Production tag is still Tailwind indigo** (`#eef2ff`/`#3730a3`, dark `#1e1b4b`/`#c7d2fe`). It is a tag color, which the spec keeps. Being the one indigo now helps it read as a tag. **Proposal:** none, unless the owner wants it changed.
- **The log viewer's DEBUG word was `text-primary`,** standing in for Odoo's terminal blue. Now it is the same green as INFO's word (ΔE 2.3 in light). Today's log has no DEBUG lines, so the shots don't show it.
  - **Proposal:** DEBUG in Ink 2 (5.73:1 on light Rail, 7.45 on dark).
  - `--chart-1` blue would fail as text on light Rail (3.82:1).
- **The CPU and RAM meters (`kit/usage-bar.tsx`) fill with `bg-primary`,** so a nearly full meter is now green, which reads as "fine".
  - **Proposal:** fill with `--chart-1`, the data color: 4.13:1 on Paper and 3.36:1 on the meter's Line track, enough for a graphic.

### Follow-ups

- The proposals above, as one small web task, once the owner picks.
