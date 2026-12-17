# 0013: A dashboard like Cloudflare's

Date: 2026-12-16

## Context

The owner asked for the UI of Cloudflare's dashboard, keeping Zillsh's top bar and colors. It replaces the compact, Linear-like look of [0007](0007-compact-dashboard.md). The design is in [the M26 spec](../superpowers/specs/2026-12-16-cloudflare-style-dashboard-design.md).

## Decision

The owner's answers are marked (owner). The rest are the coordinator's calls, listed in the spec.

1. **Cloudflare's look, our top bar and colors (owner).** Paper cards on a grey ground, 14px text, 36px controls, large page titles with a description.
2. **An instance's sections stay tabs (owner).** The sidebar always shows the team's pages.
3. **Content stays full width (owner).** Cloudflare's template stops at 1400px.
4. **The reference is Kumo, Cloudflare's open-source component library, and memory (owner).** We take its measurements, not the package.
5. **It comes after T-115 and before M21 (owner),** so M21 to M23 build their screens once.

## Consequences

- **0007 is amended:** its points 1 (the page bar) and 2 (density, unboxed lists and forms) no longer hold. ⌘K, the shortcuts, the list view by default, the glyphs and the top bar stay.
- **0004, point 13:** content still spans the window beside the sidebar, now as cards 24px from its edges.
- Fewer rows fit: about 14 instances at 1440×900, where there were 20.
- **Amended on 2026-12-17 (T-120, the owner):** the top bar and the team switcher's row are 58px, as Cloudflare's, no longer 44px, and the search field is 36px. Live, the bell and the avatar keep their 28px.
