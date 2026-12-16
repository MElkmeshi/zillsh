---
id: T-117
title: A dashboard like Cloudflare's
area: web
status: done
depends_on: [T-115]
---

# T-117: A dashboard like Cloudflare's

## Goal

Every page looks like Cloudflare's dashboard, with Zillsh's top bar and colors. Nothing a page shows or does changes.

## Context

- [Decision 0013](../decisions/0013-cloudflare-style-dashboard.md) and the M26 spec, [`docs/superpowers/specs/2026-12-16-cloudflare-style-dashboard-design.md`](../superpowers/specs/2026-12-16-cloudflare-style-dashboard-design.md). Build what it says.
- `apps/web/AGENTS.md`, `apps/web/src/app/globals.css`, `apps/web/src/components/ui/` and `apps/web/src/components/kit/`.
- `apps/web/e2e/layout.spec.ts`, `e2e/pages.ts` and `e2e/screenshots.spec.ts`.

## Deliverables

1. The tokens and the shadcn components at the spec's sizes. The top bar looks as before.
2. The sidebar with its groups, and `PageHeader` in place of the page bar, the record header and the form intro.
3. The kit: lists as cards with the pager at their foot, panels, form sections, banners, the stat strip, empty states, status pills and tags.
4. Every page swept, with its description.
5. `apps/web/AGENTS.md`'s Page layout rewritten. Unit tests, `layout.spec.ts` and the specs that use the page bar or the pager updated.

## Acceptance criteria

1. Lint, `tsc`, the unit tests and the build pass.
2. `layout.spec.ts` checks the spec's positions, and the full browser suite passes once on a fresh stack.
3. Screenshots of every page, light and dark at 1440×900, are in `test-results/`, looked at one by one.
4. `git diff` shows no color value changed in `globals.css`, and no new dependency.

## Notes

Done 2026-12-16 on `web/T-117-cloudflare-design`, rebased on `main` after T-115 (`1905e79`).

**What was built:** what the spec says, on every page. `PageHeader` replaces the page bar, the record header and the form intro; `kit/surface.ts` holds the card's classes; lists, panels, form sections and form footers are cards; the sidebar is grouped. No color value in `globals.css`, no dependency and no API changed.

**Found on the screenshots and fixed**

- Links drawn with `buttonVariants()` had no visible border: each variant now names its own.
- Domains at 1440: a failed certificate's message is cut shorter, so "checked … ago" stays in view. Its title has it all.
- Activity: one long message pushed Instance, By and When out of view, as it did before this task. It is now cut, with the whole message in its title.
- Metrics: the axis clipped "172 MB", as it did before, and wrapped "229 MB". It is 16px wider.

**Checks**

1. Lint, `tsc`, the unit tests (83 files, 464 tests) and the production build pass on the final code.
2. **The browser suite passed, but not in one run.** On a fresh stack the first run stopped early: `live.spec.ts`'s first test typed a team's name before the form was hydrated, so Create team stayed disabled, and the 63 tests that depend on its project did not run. `newTeam` in `e2e/helpers.ts` now opens the form again when that happens. The rest then ran project by project on the same stack. One more failed, `layout.spec.ts`: its gap check left out a form footer stuck to the window's bottom, though the page was right. The check was corrected and passed. In all, 76 passed and 9 are skipped without `ZILL_E2E_SCREENSHOTS` (the 8 screenshot tests passed with it).
3. After the last three fixes above, only the fast checks, the build, `layout.spec.ts`, `overview.spec.ts` and the screenshots ran again.
4. The 164 screenshots are in `test-results/T-117/`: every page, light and dark at 1440, and the main ones at 768. All were looked at on contact sheets, the doubtful ones at full size.

**Left out on purpose:** Cloudflare's expandable sidebar items and documentation links, and Kumo's gradients and striped rows.

**What it costs:** larger rows, so about 14 instances fit at 1440×900 instead of 20. A page's actions scroll away with its header; ⌘K and the shortcuts still reach them.
