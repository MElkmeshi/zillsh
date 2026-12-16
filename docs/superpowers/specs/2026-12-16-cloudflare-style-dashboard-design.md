# M26: A dashboard like Cloudflare's: design

Status: the owner asked for it and answered the questions below on 2026-12-16, then said to build it. The rest are the coordinator's calls, listed as such. Decision: [0013](../../decisions/0013-cloudflare-style-dashboard.md).

This replaces the look of [the compact dashboard (M15)](2026-12-11-compact-dashboard-design.md). What M15 says about behavior stays: statuses' words and glyphs, ⌘K and the shortcuts, roles, what each page shows.

## Why

The owner wants the UI and design of Cloudflare's dashboard, with Zillsh's own top bar and colors. It should look familiar and finished.

**Non-goals:** new features, API changes, new data, a new typeface, a new dependency.

**Anti-goals:** Cloudflare's brand (its name, logo, orange or blue), a status shown by color alone, pages laid out by hand instead of with the kit, a page narrower than the window.

## The owner's answers (2026-12-16)

1. **An instance's sections stay tabs,** as on a Cloudflare Worker. The sidebar always shows the team's pages.
2. **Full width stays** (decision 0004, point 13). Cloudflare's own page template stops at 1400px.
3. **The reference is Kumo and memory.** [Kumo](https://github.com/cloudflare/kumo) is Cloudflare's open-source component library (MIT, v2.21.0): its source gives the measurements here. Nobody looked at the live dashboard, so page layouts may differ from it.
4. **When:** after T-115, before M21, so M21 to M23 build their screens once.

## Approaches

| Approach | Trade-off | Chosen |
|---|---|---|
| **Restyle our tokens, components and kit** | Every page composes the kit, so most change at once. Colors, icons, tests and accessibility stay | **Yes** |
| Install Kumo | The real components, but its own colors and icons, about 8 more packages, and all 28 pages rewritten. Overriding its brand color is not documented | No |
| Restyle page by page | Pages drift apart, against "same thing, same place" | No |

## Tokens

**Colors:** every value in `globals.css` stays. Only where they are used changes:

| Role | Was | Now |
|---|---|---|
| Paper | The content area | The sidebar, the top bar, cards, fields, menus, dialogs |
| Rail | The sidebar, list headers, code | The page's ground behind the cards, card and list headers, code |
| Green | Primary button, focus, links, selected item's marker | The same, without the marker |

**Type** (Inter):

| Step | Was | Now | Used for |
|---|---|---|---|
| Tag | 11 / 16 | 12 / 16, 500 | Tags, status pills, keyboard hints |
| Small | 12 / 16 | 13 / 18 | Sidebar items, column headers, help text, meta |
| Base | 13 / 20 | 14 / 20 | Body, rows, fields, buttons (500), tabs (500) |
| Emphasis | 14 / 20 | 16 / 24, 600 | Section and dialog titles |
| Title | 20 / 28 | 30 / 36, 600 | A page's title; 24 / 32 below 768px |
| Stat | 22 / 28 | 24 / 32, 600 | Numbers on the Overview |
| Mono | 12 / 18 | 13 / 20 | Logs, code, commits |

**Corners:** 8px on controls, cards, menus and lists; 12px on dialogs; 6px on menu items; tags and status pills are fully round.

**Shadows:** a 1px soft shadow (`shadow-xs`) on buttons and cards. Menus and dialogs keep theirs.

**Controls:** buttons, fields, selects and toolbar controls are all 36px; small buttons 28px; menu items 32px. Nothing to click is under 24px.

## The shell

```
┌───────────────┬──────────────────────────────────────────────────────────┐
│ [Z] Ops     ▾ │         [⌕ Search or jump to…     ⌘K]      ● Live 🔔 (A) │  top bar: unchanged
├───────────────┼──────────────────────────────────────────────────────────┤
│ ▦ Overview    │                                                          │
│               │  Instances                              [New instance]   │  title, 30px
│ Resources     │  The Odoo instances on this team's servers.              │  description
│ ◫ Instances 4 │                                                          │
│ ▤ Servers   2 │  [⌕ Search instances ] [All statuses ▾]          [≡ ⊞]   │  toolbar
│               │  ┌────────────────────────────────────────────────────┐  │
│ Team          │  │ Name     Status       Server      Version   …      │  │  header, 40px, Rail
│ ≋ Activity    │  ├────────────────────────────────────────────────────┤  │
│ ⚙ Settings    │  │ shop     (● Running)  prod-eu-1   17.0      …   ⋯  │  │  rows, 44px
│ ⓘ About       │  │ crm      (⊗ Failed)   web-1       16.0      …   ⋯  │  │
├───────────────┤  ├────────────────────────────────────────────────────┤  │
│ «             │  │ 1–4 of 4                               ‹ Previous …│  │  footer, 52px
└───────────────┴──┴────────────────────────────────────────────────────┴──┘
    256px, Paper            the ground is Rail; everything sits 24px in
```

- **The top bar is untouched:** 44px, the search centered, then Live, the bell and the avatar at 28px. It keeps its own sizes even though the shared controls grow.
- **The sidebar:** 256px, Paper with a Line at its edge; collapsed 56px.
  - The team switcher stays a 44px row whose Line continues the top bar's.
  - Items: 34px, Small 500, Ink, 12px side padding, 8px corners, a 16px icon in Ink 2, 12px between them. The current one has the Selected surface, no marker.
  - Groups, each with a Small 500 Ink 2 label: Overview on its own, then **Resources** (Instances, Servers) and **Team** (Activity, Settings, About). Collapsed, a Line replaces a label.
  - Its foot is a 48px row with a Line above: the collapse button.
- **The ground:** the content area is Rail. Everything on it sits 24px from its edges (16px below 768px). Bands no longer run edge to edge.

## The page header

One per page (`PageHeader`). It replaces the page bar, the record header and the form intro. It scrolls away: only the top bar sticks. ⌘K and the shortcuts still reach every action.

```
Instances / shop
shop  (● Running) (Production) (Community)     [Update now] [Open Odoo ↗] ⋯
🌐 https://shop.example.com   ▤ prod-eu-1   ◈ Odoo 17.0

[ Overview | Repositories | Updates | Logs | Mail | Shell | … | Settings ]
```

- 24px below the top bar; then, in order: the breadcrumb (Base, Ink 2), only when the page has a parent; the title (h1) with its pills, and at the right of the same line the page's controls, secondary actions, primary action and "⋯"; one line of description or the record's properties; the tabs.
- 24px between the header and what follows.
- **Every list page, the Overview, Settings' tabs and About have a description.** The texts are in Pages.
- **Tabs** (`RecordTabs`) are Cloudflare's segmented control: a 36px track on Hover with a Line around it and 8px corners, the current tab a Paper segment with a Line and a soft shadow. They are still links with `aria-current="page"`. Too many for the width, the track scrolls inside itself.

## The kit

- **A list (`DataList`, `SortableList`)** is a card: Paper, a Line around it, 8px corners, `shadow-xs`.
  - A 40px header on Rail, Small 500, Ink 2. Rows are 44px with a Line between them and Hover on hover. Cells have 12px side padding, 16px at the card's edges (12 as Kumo has, so the Instances list fits at 1440px). No cell wraps.
  - **The pager moves from the toolbar to the card's foot:** a 52px row, "1–25 of 42" at the left, Previous and Next at the right. A grid of cards has it below the grid.
  - Two lists on one page are 24px apart, each under its `ListHeading`: Emphasis, its count, one line of description.
- **The toolbar (`ListToolbar`)** is a row on the ground above the card, 16px from it: the 36px search first, then the filters, then at the right the count or the list's own controls.
- **An empty list** shows, centered, 48px above and below: a 32px icon in Ink 3 when the list has one, the message, and its action.
- **A panel (`Panel`)** is Cloudflare's layered card: a Line-bordered box on Rail with a 44px header (Base 500, Ink 2, its action at the right), and in it a Paper card with the content, 16px padding.
- **A form section (`FormSection`)** is a Paper card with 24px padding. From `lg` it keeps its two columns inside the card: the title and description in the left third, the fields in the right two thirds. Cards are 16px apart.
- **The danger zone** is the last card, with a red border.
- **The form footer** is a card as wide as the form's, 60px, its buttons at the right. While its form has changes it sticks 16px above the window's bottom.
- **The stat strip** is one card, its five numbers separated by Lines: the label first, then the value, then the note.
- **Banners** (a failed run, a stopped instance, an update) are rounded boxes with their tinted surface, 16px side padding and 12px above and below, between the header and the content.
- **A status** is its glyph and word in a round, Line-bordered pill, 24px tall, on Paper: Cloudflare's dot badge, with our glyph instead of the dot so it never depends on color. The words keep T-098's colors. **Tags** (Production, the edition) are round and keep their tints.
- **Dialogs:** 12px corners, 24px padding, the title at Emphasis. **Menus:** 8px corners, 6px padding, 32px items.
- **Instance cards** are Paper with a Line, 8px corners, 16px padding, `shadow-xs`.

## Pages

Every page keeps its content and behavior. The descriptions, one line each:

| Page | Description |
|---|---|
| Overview | What is running, updating or needs attention in this team. |
| Instances | The Odoo instances on this team's servers. |
| Servers | The Ubuntu servers this team's instances run on. |
| Activity | What happened in this team, newest first. |
| Settings | The team's name, members, backup storages and notifications. |
| Teams | The teams you belong to. |
| About | This Zillsh's version, licenses and system info. |

- **Logs, Shell and an update's log** fill the height left under the tabs, each in a card.
- **`/login`, `/setup` and `/invite/…`** stay narrow: a centered card on Rail.

## Rules that change

- **Decision 0004, point 13 (full width):** still no `max-width` inside `main`. Content now spans the window beside the sidebar, 24px in on both sides.
- **Decision 0007:** points 1 (the page bar) and 2 (density, unboxed lists and forms) are replaced.
- **A 1440×900 window shows about 14 instances** instead of 20. That is the price of the look.

## Testing

- Unit tests for the changed kit. `e2e/layout.spec.ts` checks the new positions: the sidebar 256px, the top bar as before, one page header 24px under it with the title and the last action on the content's edges, every card spanning the content, rows 44px, nothing narrower than the content, and nothing overflowing at 768px.
- The full browser suite once, at the end, on a fresh stack, and screenshots of every page in light and dark.

## Calls made by the coordinator

- Kumo's numbers, with these exceptions: the search, avatar and bell keep our top bar's 28px; the switcher row is 44px, not 58, to meet the top bar; buttons are flat green, without Kumo's gradient; rows are not striped.
- The page header scrolls away. M15's page bar stuck.
- lucide icons and Inter stay.
- **Left out:** Cloudflare's expandable sidebar items (Settings with its tabs under it) and its per-page links to documentation, which Zillsh doesn't have.
