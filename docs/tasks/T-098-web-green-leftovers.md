---
id: T-098
title: The green primary's leftovers
area: web
status: done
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

**Done, 2026-12-14.**

### What changed

1. **The good word:**
   - `StatusPill`'s good word is `text-foreground` (Ink); its glyph stays `text-status-good`. Warning, critical and neutral words are unchanged.
   - The Overview's "Nothing needs attention" is Ink, with its check icon green.
   - **Decision:** the icon takes `text-status-good`, the same green as every good glyph. Before, it was `text-status-good-text`, from the line's own color. I read "it works the same way" as the pill's way. The icon is 3.03:1 on light Paper, as every good glyph is, which is enough for a graphic.
   - The other `text-status-good-text` uses are untouched: the diff view, Test connection's result, the settings-file check icon and INFO's word.
2. **Selected** is **`#e3ece7`** in the light theme and **`#262f2a`** in the dark. It is not T-097's `#e7f6ed` and `#16291f`; see below.
3. **DEBUG** is `text-muted-foreground` (Ink 2). INFO stays `text-status-good-text`.
4. **The meters** (`kit/usage-bar.tsx`) fill with `bg-chart-1`.
5. **Docs:**
   - Decision 0007: one dated line after T-097's.
   - The compact spec:
     - the Selected row, with a dated line under the color table
     - the Status section: "A good word is Ink, its glyph green", and "Every other word keeps today's color"
     - Left as it was: its "Calls made after the builder check" list. It records that day's calls, as T-097 left the owner's answers.
   - apps/web/AGENTS.md's Statuses convention.
   - `globals.css`: a comment on the light `--selected`. The block comment above `:root` names no tint, and its claims still hold: Ink 2 and the green meet 4.5:1 on Selected.

### Selected: why not T-097's tints

**T-097's tints read as the good surface in the screenshots,** on `instance-settings-a-version-compared-with-the-current-file-1440-*`.
- The sidebar's current item and the diff's added line were the same mint band, each with a green bar at its left. They looked the same in both themes.
- **By the numbers** (OKLab ΔE ×100):
  - light: `#e7f6ed` is 1.94 from `#ecfdf3`
  - dark: `#16291f` is 1.30 from `#0d2a1c`
- **Why:** the good surface sits on the primary's own hue (160° against 161°). So a tint on that hue can only read apart by chroma and lightness.

**The final tints** keep the green's hue (161 to 162°). They have less chroma than the good surface (0.012 to 0.015, against its 0.022 to 0.044), and sit one step of lightness away from it: darker in the light theme, lighter in the dark. The retaken shots show a grey green, apart from the diff's mint.

| | Light `#e3ece7` | Dark `#262f2a` |
|---|---|---|
| Ink on it | 14.44:1 | 11.45:1 |
| Ink 2 on it | 5.14:1 | 5.32:1 |
| The primary on it (text, and the 2px marker) | 5.05:1 | 5.43:1 |
| ΔE from Hover | 2.70 (T-097's: 2.17; the old indigo's: 1.61) | 6.83 (T-097's: 4.86) |
| ΔE from the good surface | 4.51 (T-097's: 1.94) | 4.68 (T-097's: 1.30) |

- **The method:** WCAG 2 relative luminance and OKLab, computed with node in the dev container (the script is not committed).
- **T-097's tints, for the record:**
  - Ink 15.59 light, 12.72 dark
  - Ink 2 5.55 and 5.90
  - the primary 5.45 and 6.03
- **Against Hover:** no shot shows a hovered row, since the screenshots move the mouse away. The table's ΔE stands in for that. Selected is the darker and greener of the two in the light theme, and the lighter of the two in the dark.

### The other figures

- **The meters** fill with `--chart-1`. A graphical object needs 3:1:

  | Fill | On its track (Line) | On Paper | On Hover (a hovered row) |
  |---|---|---|---|
  | Light `#257de0` | 3.36:1 (track `#e6e8ec`) | 4.13:1 | 3.65:1 |
  | Dark `#338ced` | 4.55:1 (track: Line, white at 7% over Paper, about `#222428`) | 5.41:1 | 4.91:1 |

- **DEBUG in Ink 2,** on Rail: 5.73:1 light, 7.45:1 dark.
- **A good word in Ink,** on Paper: 17.41:1 light, 15.43:1 dark.

### Checks

- **Fast checks,** run before the Selected change:
  - `next typegen` and `tsc --noEmit`: clean
  - `eslint`: clean
  - `vitest`: 82 files, 442 tests passed (441 before, plus one new status-pill test)
  - **The tests updated:**
    - `status-pill.test.tsx`: each tone's word class; a good word is Ink with a green glyph
    - `team-overview.test.tsx`: Ink words, a green icon
    - `instance-log.test.tsx`: DEBUG is `text-muted-foreground`
    - `usage-bar.test.tsx`: the fill is `bg-chart-1`, not `bg-primary`
  - **After the Selected change,** which touched only `globals.css`, I reran the three tests that read it (status-pill, data-list, brand-mark): 15 passed.
- **The `layout` project,** from a fresh stack (`down -v`, then up), with its dependencies: **70 passed, 1 skipped, in 33.2 min.** The skipped one is about.spec.ts's screenshots, which skip without `ZILL_E2E_SCREENSHOTS`.
  - It ran with T-097's tints. The later change was a CSS value, and the layout project checks no colors.
- **Screenshots,** on the same stack:
  - `ZILL_E2E_SCREENSHOTS=T-098 … --project screenshots --no-deps -g "every page|Database tab"`: 2 passed, 104 files in `apps/web/test-results/T-098/`.
  - "Database tab" is there because "every page" catches the Logs tab before the log loads ("Loading the log…"). `log-error-*` shows it loaded.
  - The ones asked for, each `-light` and `-dark`:
    - `overview-1440`
    - `instances-as-a-list-1440`
    - `instance-overview-1440`
    - `instance-logs-1440`, and `log-error-1440` loaded
    - `instance-metrics-1440`
    - `command-menu-1440`
    - `a-server-1440`
    - `notifications-open-1440`
  - The Selected check: `instance-settings-a-version-compared-with-the-current-file-1440`.

### What the screenshots show

- **The good word:**
  - On the instance's page, "Running" (Ink, green dot) now reads apart from the green URL under it, and "Succeeded" from "View update" beside it.
  - On the Overview, "Nothing needs attention" (Ink, green check) reads apart from "View all".
  - In the lists and on a server's page, "Running" and "Ready" are Ink with their green glyph.
- **Selected:**
  - The sidebar's current item, the command menu's active row, the avatar, the view switch, Wrap's pressed toggle and the bell's unread rows are now a grey green, not indigo.
  - They read apart from the diff's added lines in both themes.
- **The meters:** blue on the Instances list and the instance's Overview, in both themes.
- **DEBUG:** not in the shots. Odoo logs at info level, so the log has no DEBUG lines; the unit test pins the class. INFO stays green.

### For the owner

- **The top bar's "Live" word** (`live/live-indicator.tsx`) is still `text-status-good-text`, beside the bell. It isn't a status pill, and neither of the task's lists names it, so I left it. It isn't near a green link. If the owner wants every good word in Ink, it is a one-class change.
- **The roadmap** still names T-097's proposed Selected tints (`#e7f6ed`, `#16291f`) under the leftovers. That file is the owner's.
