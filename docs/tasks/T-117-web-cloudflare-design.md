---
id: T-117
title: A dashboard like Cloudflare's
area: web
status: in-progress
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
