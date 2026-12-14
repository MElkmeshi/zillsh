---
id: T-097
title: The primary color is green, #13704c
area: web
status: in_progress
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
