---
id: T-098
title: The green primary's leftovers
area: web
status: in_progress
depends_on: [T-097]
---

# T-098: The green primary's leftovers

## Goal

T-097 made the primary green and found four places where the dashboard no longer reads right. The owner (2026-12-14) said yes to all four of its proposals:

1. **A good status's word is in Ink;** its glyph stays green. In the light theme the primary #13704c and the good word #067647 are almost the same green (ΔE 2.3). "Running" above the green URL, and "Succeeded" beside "View update", read as one more link.
2. **The Selected surface is green-tinted,** not indigo.
3. **The log viewer's DEBUG word is Ink 2,** not the primary, which made it the same green as INFO.
4. **The CPU and RAM meters fill with `--chart-1`,** not the primary, so a full meter no longer reads as "fine".

## Context

- **T-097's Notes,** in [T-097](T-097-web-primary-green.md): the clash, the proposals and their contrast figures.
- **The good word:**
  - `components/kit/status-pill.tsx`, where `tones.good.word` is `text-status-good-text` and the glyph is `text-status-good`.
  - The Overview's "Nothing needs attention" line, `components/team-overview.tsx` line 288: a good line beside "View all". It works the same way: its icon stays green, its words go to Ink.
  - **Leave the other `text-status-good-text` uses as they are:**
    - `kit/diff-view.tsx`: a diff's added lines and their signs
    - `storage-dialog.tsx`: Test connection's result
    - `settings-file.tsx`: a check's icon
    - `instance-log.tsx`: INFO's word
- **Selected:** `globals.css`, `--selected`: `#eef0ff` in the light theme, `#1e2140` in the dark. T-097 proposed **`#e7f6ed`** and **`#16291f`**.
  - It sits under the sidebar's current item, the command menu's active row, the avatar, the Instances view switch and the bell's unread rows.
  - The good status's surface is `#ecfdf3` (light) and `#0d2a1c` (dark). Selected must not read as that.
- **DEBUG:** `components/instance-log.tsx`, `wordColor.debug` is `text-primary`. Ink 2 meets 4.5:1 on Rail in both themes (5.73:1 light, 7.45 dark, from T-097). `--chart-1` fails as text on light Rail (3.82:1).
- **The meters:** `components/kit/usage-bar.tsx` line 43, `bg-primary`.
- **The rules:**
  - apps/web/AGENTS.md's Statuses and Charts conventions
  - [decision 0007](../decisions/0007-compact-dashboard.md), point 5: "Each word keeps today's color"
  - the compact design spec, `docs/superpowers/specs/2026-12-11-compact-dashboard-design.md`

## Deliverables

1. **The good word:**
   - `StatusPill`'s good word is Ink (`text-foreground`); its glyph stays `text-status-good`.
   - Warning, critical and neutral words keep their colors.
   - The Overview's "Nothing needs attention" follows: green icon, Ink words.
   - A status is still a glyph and a word, so nothing depends on color.
2. **Selected:**
   - `--selected` becomes `#e7f6ed` in the light theme and `#16291f` in the dark.
   - Verify with the WCAG formula, using node in the dev container, that Ink, Ink 2 and the primary meet 4.5:1 on each.
   - Check that it reads apart from Hover and from the good surface. If either looks the same in the screenshots, pick a nearby tint that does, and record why.
3. **DEBUG** is Ink 2. INFO stays green.
4. **The meters** fill with `--chart-1`. Verify the fill meets 3:1 against its track and the Paper behind it in both themes, as a graphical object must.
5. **The docs:**
   - one dated line in decision 0007's record: the owner changed point 5 for "good" on 2026-12-14
   - the compact design spec's Statuses and Selected lines
   - apps/web/AGENTS.md's Statuses convention, where a good status's word is now Ink
   - the comment in `globals.css` if it names the tint

## Acceptance criteria

1. **Fast checks:** `tsc`, eslint and vitest pass, with the tests that pin these classes updated: `status-pill.test.tsx`, `instance-log.test.tsx`, `team-overview.test.tsx`, and a usage bar test if one exists.
2. **Contrast:** every figure from deliverables 2 and 4 is in Notes.
3. **The `layout` browser project** passes once, from a fresh stack.
4. **Screenshots** in `test-results/T-098/`, light and dark at 1440 wide:
   - the Overview
   - the Instances list
   - an instance's page
   - its Logs tab
   - its Metrics tab
   - the command menu open
   - a server's page
   - the bell open

## Out of scope

- **The other status colors,** the chart palette, and tags (the Production tag stays as it is).
- **The zill.sh website.**

## Notes
