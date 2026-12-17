import { expect, test, type Page } from "@playwright/test";
import { fileNameOf, openPage, pagesToWalk, type Entry } from "./pages";
import { admin } from "./test-user";

// The layout's fixed positions (the Cloudflare-style design, decision 0013: the shell,
// with T-078's top bar, the page header and the kit's cards) and the full-width rule
// (decision 0004, point 13, as M15 amends it), checked on every page an owner reaches
// (e2e/pages.ts). Runs last, on what the projects before it leave.

/** The full-width rule's viewport first, then the other widths everything must line up at. */
const widths = [1440, 1280, 1920];
/** Below 1024px the sidebar is hidden and the top bar has its menu button; below `lg` sections stack; nothing may overflow sideways. */
const narrow = 768;
/** Everything on the ground sits 24px from its edges, from 768px. The top bar's ends too. */
const inset = 24;
/** The top bar's height, and the sidebar's team switcher row's: 58px, as Cloudflare's (T-120). */
const barHeight = 58;
/** The top bar's search field: the kit's control height. */
const searchHeight = 36;
/** The sidebar's width, open. */
const sidebarWidth = 256;
/** Between the top bar and the page header, and between the header and what follows. */
const headerGap = 24;
/** Between cards stacked one above the other. */
const cardGap = 16;
/** A list row: 44px, a pixel more for its Line. */
const rowHeight = 45;

test("every page keeps the layout's positions", async ({ page }) => {
  test.setTimeout(30 * 60_000); // about 35 pages, each compiled on its first visit by next dev
  // Leaving a form with unsaved changes (the Settings entry types in one) asks first: leave.
  page.on("dialog", (dialog) => void dialog.accept());

  const entries = await pagesToWalk(page);
  for (const entry of entries) {
    await check(page, entry);
    if (entry.name === "Overview, empty team") {
      // One panel that says where to start, not lists.
      await expect(page.getByRole("region", { name: "Get started" })).toBeVisible();
    } else if (entry.empty && entry.paginated) {
      await test.step(`${entry.name}: the empty state is inside the list`, async () => {
        const lists = await listsOf(page);
        expect.soft(lists.length, `${entry.name}: a list`).toBeGreaterThan(0);
        expect.soft(lists.map((list) => list.rows), `${entry.name}: no rows`).toEqual(lists.map(() => 0));
      });
    }
  }

  // The Overview, with data and empty, at each width, for the owner (T-053).
  const overview = (name: string) => entries.find((entry) => entry.name === name)!.path;
  for (const [name, path] of [
    ["with-data", overview("Overview")],
    ["empty", overview("Overview, empty team")],
  ]) {
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      await openPage(page, path);
      await expect(page.getByLabel("Loading activity")).toHaveCount(0);
      await page.screenshot({ path: `test-results/overview/${name}-${width}.png`, fullPage: true, animations: "disabled" });
    }
  }
});

/**
 * Every visible list in page order: its kind (data-list="primary" or "secondary"), its
 * rows, the text of its empty state, whether it is a grid of cards each with a border,
 * whether a toolbar comes right before it, and its pager: a list card's last row, or
 * right below a grid of cards.
 */
function listsOf(page: Page) {
  return page.evaluate(() => {
    const shown = (element: Element) => element.getClientRects().length > 0;
    const near = (a: number | undefined, b: number) => a !== undefined && Math.abs(a - b) <= 1;
    const bordered = (box: Element) => parseFloat(getComputedStyle(box).borderTopWidth) >= 1;
    type Pager = { spans: boolean; height: number; rangeAtStart: boolean; arrowsAtEnd: boolean };
    const lists: {
      kind: string | null;
      rows: number;
      emptyState: string;
      cards: boolean;
      cardsBordered: boolean;
      toolbar: boolean;
      pager?: Pager;
    }[] = [];
    let toolbar = false; // a toolbar belongs to the list after it
    for (const element of document.querySelectorAll("main :is([data-list], [data-list-toolbar])")) {
      if (!shown(element)) continue;
      if (element.matches("[data-list-toolbar]")) {
        toolbar = true;
        continue;
      }
      const grid = element.matches("ul[data-card-grid]");
      const cards = grid ? [...element.querySelectorAll(":scope > [data-card]")] : [];
      const last = element.lastElementChild;
      const inside = !grid && last?.matches("[data-pager]") ? last : undefined;
      const below = grid && element.nextElementSibling?.matches("[data-pager]") ? element.nextElementSibling : undefined;
      let pager: Pager | undefined;
      const foot = inside ?? below;
      if (foot && shown(foot)) {
        // Inside a card it spans the card within its border; below a grid, the grid.
        const outer = element.getBoundingClientRect();
        const card = getComputedStyle(element);
        const left = outer.left + (inside ? parseFloat(card.borderLeftWidth) : 0);
        const right = outer.right - (inside ? parseFloat(card.borderRightWidth) : 0);
        const box = foot.getBoundingClientRect();
        const style = getComputedStyle(foot);
        pager = {
          spans: near(box.left, left) && near(box.right, right),
          height: box.height,
          rangeAtStart: near(foot.firstElementChild?.getBoundingClientRect().left, box.left + parseFloat(style.paddingLeft)),
          arrowsAtEnd: near(
            foot.querySelector('[aria-label="Next page"]')?.getBoundingClientRect().right,
            box.right - parseFloat(style.paddingRight),
          ),
        };
      }
      lists.push({
        kind: element.getAttribute("data-list"),
        rows: cards.length || element.querySelectorAll("tbody tr").length,
        emptyState: element.querySelector("[data-empty-state]")?.textContent?.trim() ?? "",
        cards: cards.length > 0,
        cardsBordered: cards.every((card) => card.firstElementChild !== null && bordered(card.firstElementChild)),
        toolbar,
        pager,
      });
      toolbar = false;
    }
    return lists;
  });
}

/**
 * The rows of every visible table list that are taller than one 44px line (a Line
 * under each adds a pixel): a cell that wraps makes its row grow.
 */
function tallRows(page: Page) {
  return page.evaluate(
    (most) =>
      [...document.querySelectorAll("main [data-list] tbody tr")]
        .filter((row) => row.getClientRects().length > 0)
        .map((row) => ({ height: row.getBoundingClientRect().height, text: row.textContent?.trim().slice(0, 60) }))
        .filter(({ height }) => height > most)
        .map(({ height, text }) => `${Math.round(height)}px: ${text}`),
    rowHeight,
  );
}

/** Buttons and menu items that delete or remove, outside a "⋯" menu, a danger zone or a confirm dialog. */
function misplacedDestructive(page: Page) {
  return page.evaluate(() => {
    const allowed = '[role="menu"], [data-danger-zone], [role="alertdialog"]';
    const shown = (element: Element) => element.getClientRects().length > 0;
    const named = /^(Delete|Remove|Revoke)\b/i;
    return [...document.querySelectorAll('[data-destructive], button, [role="menuitem"]')]
      .filter((element) => shown(element) && !element.closest(allowed))
      .filter((element) => element.matches("[data-destructive]") || named.test(element.textContent?.trim() ?? ""))
      .map((element) => element.textContent?.trim());
  });
}

async function check(page: Page, { name, path, paginated, prepare }: Entry) {
  await test.step(name, async () => {
    await page.setViewportSize({ width: widths[0], height: 900 });
    await openPage(page, path);
    await expect(topBar(page).getByRole("button", { name: admin.name })).toBeVisible();
    // Live shows once the team's stream first answers.
    if (inTeam(page)) await expect(topBar(page).getByRole("status")).toBeVisible();
    if (prepare) await prepare(page);

    // One page header, and one h1, in it; at most one primary action.
    await expect.soft(page.locator("[data-page-header]:visible"), `${name}: one page header`).toHaveCount(1);
    await expect.soft(page.locator("main h1:visible"), `${name}: one h1`).toHaveCount(1);
    await expect.soft(page.locator("[data-page-header]:visible h1"), `${name}: the h1 in the page header`).toHaveCount(1);
    expect
      .soft(await page.locator("[data-primary-action]:visible").count(), `${name}: at most one primary action`)
      .toBeLessThanOrEqual(1);

    // Delete and remove only in a "⋯" menu, a danger zone or a confirm dialog, and last in a menu.
    expect.soft(await misplacedDestructive(page), `${name}: destructive actions in their places`).toEqual([]);
    const more = page.locator("[data-page-actions]").getByRole("button", { name: "More actions" });
    if (await more.isVisible()) {
      await more.click();
      const items = page.getByRole("menu").getByRole("menuitem");
      await expect(items.first()).toBeVisible();
      const destructive = await items.evaluateAll((all) => all.map((item) => item.hasAttribute("data-destructive")));
      const ordered = [...destructive].sort((a, b) => Number(a) - Number(b));
      expect.soft(destructive, `${name}: destructive menu items last`).toEqual(ordered);
      expect.soft(await misplacedDestructive(page), `${name}: destructive actions with the menu open`).toEqual([]);
      // Escape to the menu itself: the Shell tab's terminal takes the page's focus.
      await page.getByRole("menu").press("Escape");
      await expect(page.getByRole("menu")).toHaveCount(0);
    }

    // The search is the toolbar's first control.
    const toolbars = page.locator("[data-list-toolbar]:visible");
    const searchFirst = await toolbars.evaluateAll((bars) =>
      bars.map((bar) => {
        const first = bar.querySelector('a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])');
        return first instanceof HTMLInputElement && first.type === "search";
      }),
    );
    expect.soft(searchFirst, `${name}: search first in every toolbar`).toEqual(searchFirst.map(() => true));

    // Lists: at most one primary list, with its toolbar once it shows rows; a secondary
    // list has a heading with its count instead; an empty list shows its state inside it.
    const lists = await listsOf(page);
    const primary = lists.filter((list) => list.kind === "primary");
    expect.soft(primary.length, `${name}: at most one primary list`).toBeLessThanOrEqual(1);
    for (const [index, list] of lists.entries()) {
      const which = `${name}: list ${index + 1} (${list.kind})`;
      expect.soft(["primary", "secondary"], `${which} is primary or secondary`).toContain(list.kind);
      if (list.kind === "primary" && list.rows > 0) expect.soft(list.toolbar, `${which} has its toolbar`).toBe(true);
      if (list.kind === "secondary") expect.soft(list.toolbar, `${which} has a heading, no toolbar`).toBe(false);
      if (list.rows === 0) expect.soft(list.emptyState, `${which} shows its empty state inside it`).not.toBe("");
      if (list.cards) expect.soft(list.cardsBordered, `${which}: each card has a border`).toBe(true);
    }

    // A paginated page's primary list shows its pager, always: the card's 52px foot, or
    // right below a grid of cards, the range at its start and the arrows at its end.
    if (paginated) {
      const pager = primary[0]?.pager;
      expect.soft(pager, `${name}: a pager at the primary list's foot`).toBeDefined();
      if (pager) {
        expect.soft(pager.spans, `${name}: the pager spans the list`).toBe(true);
        expect.soft(Math.round(pager.height), `${name}: the pager is 52px`).toBe(52);
        expect.soft(pager.rangeAtStart, `${name}: the range at the pager's start`).toBe(true);
        expect.soft(pager.arrowsAtEnd, `${name}: the arrows at the pager's end`).toBe(true);
      }
    }

    await checkFullWidth(page, name);
    for (const width of widths) await checkPositions(page, name, width);
    await checkNarrow(page, name);
  });
}

const sidebar = (page: Page) => page.getByRole("complementary", { name: "Sidebar" });
const topBar = (page: Page) => page.getByRole("banner", { name: "Top bar" });
/** Whether the page is a team's, with Live and the bell in the top bar; the teams list and New team are not. */
const inTeam = (page: Page) => /^\/teams\/[0-9a-f-]{36}/.test(new URL(page.url()).pathname);
const near = (a: number | undefined, b: number) => a !== undefined && Math.abs(a - b) <= 1;

/** The content area's edges: from the sidebar's right edge to the window's, scrollbar aside. */
function contentEdges(page: Page) {
  return page.evaluate(() => {
    const { left, right } = document.querySelector("main")!.getBoundingClientRect();
    return { left, right };
  });
}

/**
 * The cards and rows on the ground, the outermost only (a grid's cards too): `full` for
 * those that span the content (lists, toolbars, form sections, footers and notes, the
 * stat strip, page messages and banners), the others a column's (panels, a grid's
 * cards). For each, how far it is under the lowest block above it, when nothing else is
 * between them (a list's heading is); a sticky form footer aside. And the blocks under
 * the danger zone, which must be none.
 */
function blocksOf(page: Page) {
  return page.evaluate(() => {
    const marks = {
      full: [
        "data-list-toolbar",
        "data-list",
        "data-form-section",
        "data-form-footer",
        "data-form-note",
        "data-stat-strip",
        "data-page-message",
        "data-failure-banner",
        "data-status-banner",
      ],
      column: ["data-panel", "data-card"],
    };
    const any = [...marks.full, ...marks.column].map((mark) => `[${mark}]`).join(", ");
    const main = document.querySelector("main")!;
    const shown = (element: Element) => element.getClientRects().length > 0;
    const sticky = (element: Element) =>
      element.hasAttribute("data-sticky") || getComputedStyle(element).position === "sticky";
    const what = (element: Element) => {
      const mark = [...marks.full, ...marks.column].find((name) => element.hasAttribute(name))!;
      const label = element.getAttribute("aria-label") ?? element.querySelector("h2")?.textContent?.trim();
      return `${mark.slice(5).replaceAll("-", " ")}${label ? ` "${label}"` : ""}`;
    };
    // Outermost: in no other block, but a grid of cards (a list) holds its cards.
    const elements = [...main.querySelectorAll(any)].filter((element) => {
      const outer = element.parentElement?.closest(any);
      return shown(element) && (!outer || outer.matches("ul[data-card-grid]"));
    });
    const rects = elements.map((element) => element.getBoundingClientRect());
    const others = [...main.querySelectorAll("*")]
      .map((element) => ({ element, rect: element.getBoundingClientRect() }))
      .filter(({ rect }) => rect.width > 1 && rect.height > 1);
    const across = (a: DOMRect, b: DOMRect) => a.left < b.right - 1 && a.right > b.left + 1;

    const gaps = elements.flatMap((b, i) => {
      const below = rects[i];
      if (sticky(b)) return [];
      const above = elements
        .map((a, j) => ({ a, rect: rects[j] }))
        .filter(({ a, rect }) => !sticky(a) && !a.contains(b) && !b.contains(a) && rect.bottom <= below.top + 1 && across(rect, below));
      if (above.length === 0) return [];
      const { a, rect } = above.reduce((x, y) => (y.rect.bottom > x.rect.bottom ? y : x));
      const between = others.some(
        ({ element, rect: other }) =>
          !element.contains(a) &&
          !element.contains(b) &&
          !a.contains(element) &&
          !b.contains(element) &&
          other.top < below.top - 1 &&
          other.bottom > rect.bottom + 1 &&
          across(other, below),
      );
      // A sticking footer shows at the window's bottom, but still takes its place between them.
      const footer = elements.some(
        (element) =>
          sticky(element) &&
          a.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING &&
          b.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_PRECEDING,
      );
      return between || footer ? [] : [{ above: what(a), below: what(b), gap: below.top - rect.bottom }];
    });

    const danger = [...main.querySelectorAll("[data-danger-zone]")].find(shown)?.getBoundingClientRect();
    const underDanger = danger
      ? elements.filter((element, i) => !sticky(element) && rects[i].top >= danger.bottom - 1).map(what)
      : [];

    return {
      blocks: elements.map((element, i) => {
        // A grid's card may end on the line between its two columns.
        const grid = element.matches("[data-card]") ? element.parentElement!.getBoundingClientRect() : undefined;
        return {
          what: what(element),
          full: marks.full.some((mark) => element.hasAttribute(mark)),
          left: rects[i].left,
          right: rects[i].right,
          gridMiddle: grid && (grid.left + grid.right) / 2,
        };
      }),
      gaps,
      underDanger,
    };
  });
}

/**
 * Every card on the content's lines, 24px in: one that spans the content on both, a
 * column's card on a line or 16px from the next column's, a grid's card on a line or
 * 8px from its grid's middle.
 */
function checkEdges(at: string, blocks: Awaited<ReturnType<typeof blocksOf>>["blocks"], edges: { left: number; right: number }) {
  const left = edges.left + inset;
  const right = edges.right - inset;
  const columns = blocks.filter((block) => !block.full);
  for (const block of blocks) {
    const middle = block.gridMiddle;
    const startsOnLine =
      near(block.left, left) ||
      (!block.full && columns.some((other) => near(other.right + cardGap, block.left))) ||
      (middle !== undefined && near(block.left, middle + cardGap / 2));
    const endsOnLine =
      near(block.right, right) ||
      (!block.full && columns.some((other) => near(other.left - cardGap, block.right))) ||
      (middle !== undefined && near(block.right, middle - cardGap / 2));
    const where = block.full ? "the content's" : "the content's or the next column's";
    expect.soft(startsOnLine, `${at}: the ${block.what} starts on ${where} left line (${block.left}px)`).toBe(true);
    expect.soft(endsOnLine, `${at}: the ${block.what} ends on ${where} right line (${block.right}px)`).toBe(true);
  }
}

/**
 * The full-width rule, at 1440px: every section is in two columns (a wide one, the
 * side-by-side diff's, has its title above fields as wide as the section's content),
 * and nothing in `main` has a max-width below the content width, except inside
 * dialogs, menus, popovers and tooltips, and text cut short with an ellipsis. Saves
 * the page's screenshot.
 */
async function checkFullWidth(page: Page, name: string) {
  const width = widths[0];
  await page.setViewportSize({ width, height: 900 });
  const edges = await contentEdges(page);
  const measured = await page.evaluate(
    (content) => {
      const shown = (element: Element) => element.getClientRects().length > 0;
      const describe = (element: Element) =>
        `<${element.tagName.toLowerCase()}> ${element.getAttribute("aria-label") ?? element.getAttribute("class")?.slice(0, 100)}`;
      const main = document.querySelector("main")!;
      const floating =
        '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [role="tooltip"], [data-slot="popover-content"]';
      const narrowed = [...main.querySelectorAll("*")]
        .filter((element) => shown(element) && !element.closest(floating))
        .flatMap((element) => {
          const style = getComputedStyle(element);
          const max = style.maxWidth;
          if (max === "none" || style.textOverflow === "ellipsis") return [];
          const below = max.endsWith("px")
            ? parseFloat(max) < content - 1
            : max.endsWith("%")
              ? parseFloat(max) < 100
              : true; // calc() and the like: say what it is
          return below ? [`${describe(element)}: max-width ${max}`] : [];
        });
      const sections = [...main.querySelectorAll("[data-form-section]")].filter(shown).map((section) => {
        const grid = section.firstElementChild!.getBoundingClientRect();
        const heading = section.querySelector("[data-form-section-heading]")!.getBoundingClientRect();
        const panel = section.querySelector("[data-form-panel]")!.getBoundingClientRect();
        const wide = section.hasAttribute("data-form-section-wide");
        return {
          title: section.getAttribute("aria-label"),
          wide,
          columns: wide
            ? panel.top >= heading.bottom - 1 &&
              Math.abs(panel.left - grid.left) <= 1 &&
              Math.abs(panel.right - grid.right) <= 1
            : panel.left >= heading.right && Math.abs(panel.top - heading.top) <= 1,
        };
      });
      return { narrowed, sections };
    },
    edges.right - edges.left,
  );
  const at = `${name} at ${width}px`;
  expect.soft(measured.narrowed, `${at}: nothing in main narrower than the content width`).toEqual([]);
  for (const section of measured.sections) {
    const layout = section.wide ? "its title above its fields, which span it" : "its title beside its fields";
    expect.soft(section.columns, `${at}: the "${section.title}" section has ${layout}`).toBe(true);
  }
  await page.screenshot({ path: `test-results/layout/${fileNameOf(name)}-${width}.png`, animations: "disabled" });
}

/**
 * The positions at `width` (from 1024px). The sidebar at the left, 256px and full
 * height; beside it, at the top of the content, the top bar, 58px and spanning the
 * content, its Line on the same line as the one under the sidebar's team switcher row;
 * in it, the search field centered in the content area and the widest thing there,
 * and Live, the bell and the avatar on one 28px line, the avatar ending 24px from the
 * window's edge. 24px under it the page header, spanning the content between its
 * lines (24px in): its crumb and title on the left line, its last action on the right
 * line, under the avatar, and on the title's line; the primary action last, or only
 * "⋯" after it; the tabs a 36px track; then, 24px under it, the page. Every card on the
 * content's lines, cards 16px apart, the danger zone last; a list's first column 16px
 * inside its card, a section's fields ending at its padding, list rows one 44px line.
 * Scrolled, the top bar stays and the page header scrolls away.
 */
async function checkPositions(page: Page, name: string, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.evaluate(() => window.scrollTo(0, 0));
  const measured = await page.evaluate(() => {
    const shown = (element: Element) => element.getClientRects().length > 0;
    const box = (element: Element | null | undefined) => {
      if (!element) return undefined;
      const { left, right, top, bottom, width, height } = element.getBoundingClientRect();
      return { left, right, top, bottom, width, height };
    };
    const header = [...document.querySelectorAll("[data-page-header]")].find(shown);
    const actions = header?.querySelector("[data-page-actions]");
    const primary = actions?.querySelector("[data-primary-action]");
    const top = document.querySelector("[data-top-bar]");
    const end = top?.querySelector("[data-top-bar-end]");
    // What follows the header: its next sibling that takes room.
    let next = header?.nextElementSibling;
    while (next && (!shown(next) || next.getBoundingClientRect().height === 0)) next = next.nextElementSibling;
    return {
      sidebar: box(document.getElementById("sidebar")),
      sidebarTop: box(document.querySelector("[data-sidebar-top]")),
      topBar: box(top),
      search: box(top?.querySelector('button[aria-haspopup="dialog"]')),
      // The top bar's controls but the search: none may be wider.
      others: [...(top?.querySelectorAll("button, [role=status]") ?? [])]
        .filter((element) => shown(element) && !element.matches('[aria-haspopup="dialog"]'))
        .map((element) => element.getBoundingClientRect().width),
      // Live, the bell and the avatar, in order.
      end: [...(end?.children ?? [])].filter(shown).map((element) => ({
        name: element.getAttribute("aria-label") ?? element.textContent?.trim(),
        ...box(element)!,
      })),
      header: box(header),
      // The bottom of the header's last line, above its 8px padding.
      headerEnd: box([...(header?.children ?? [])].filter(shown).at(-1))?.bottom,
      crumb: box(header?.querySelector('nav[aria-label="Breadcrumb"] li')),
      title: box(header?.querySelector("h1")),
      actions: box(actions),
      lastAction: box(actions?.lastElementChild),
      // What follows the primary action: nothing, or only the "⋯" button.
      afterPrimary: primary
        ? [...actions!.children]
            .slice([...actions!.children].indexOf(primary) + 1)
            .map((element) => element.getAttribute("aria-label"))
        : [],
      tabs: box(header?.querySelector('nav[aria-label="Sections"] ul')),
      next: box(next),
      // Where the text of each table list's first column starts, and its card's inner left edge.
      firstColumns: [...document.querySelectorAll("main [data-list] thead th:first-child")].filter(shown).map((cell) => {
        const list = cell.closest("[data-list]")!;
        return {
          text: cell.getBoundingClientRect().left + parseFloat(getComputedStyle(cell).paddingLeft),
          card: list.getBoundingClientRect().left + parseFloat(getComputedStyle(list).borderLeftWidth),
        };
      }),
      // Each section's fields' right edge, and its card's inside it, padding aside.
      panels: [...document.querySelectorAll("main [data-form-section] [data-form-panel]")].filter(shown).map((panel) => {
        const section = panel.closest("[data-form-section]")!;
        const style = getComputedStyle(section);
        return {
          title: section.getAttribute("aria-label"),
          right: panel.getBoundingClientRect().right,
          padding:
            section.getBoundingClientRect().right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight),
        };
      }),
    };
  });
  const edges = await contentEdges(page);
  const line = { left: edges.left + inset, right: edges.right - inset };
  const at = `${name} at ${width}px`;

  expect.soft(near(measured.sidebar?.left, 0), `${at}: the sidebar at the left`).toBe(true);
  expect.soft(near(measured.sidebar?.width, sidebarWidth), `${at}: the sidebar is 256px wide`).toBe(true);
  expect.soft(near(measured.sidebar?.height, 900), `${at}: the sidebar is full height`).toBe(true);
  expect.soft(near(measured.sidebar?.right, edges.left), `${at}: the content starts at the sidebar's edge`).toBe(true);

  // The top bar beside the sidebar, at the top of the content area.
  const top = measured.topBar;
  expect.soft(near(top?.top, 0), `${at}: the top bar at the top of the content`).toBe(true);
  expect.soft(near(top?.height, barHeight), `${at}: the top bar is ${barHeight}px`).toBe(true);
  expect.soft(near(top?.left, edges.left), `${at}: the top bar starts at the sidebar's edge`).toBe(true);
  expect.soft(near(top?.right, edges.right), `${at}: the top bar ends at the content's right edge`).toBe(true);
  expect.soft(near(measured.sidebarTop?.bottom, barHeight), `${at}: the sidebar's team switcher row ends on the top bar's Line`).toBe(true);
  // The search field centered in it, at most 480px, the widest thing in it.
  const search = measured.search;
  const middle = top && top.left + top.width / 2;
  expect.soft(near(search && search.left + search.width / 2, middle ?? -1), `${at}: the search centered in the content area`).toBe(true);
  expect.soft(near(search?.height, searchHeight) && search!.width <= 480, `${at}: the search is ${searchHeight}px tall, at most 480px wide`).toBe(true);
  expect.soft(measured.others.every((other) => other < (search?.width ?? 0)), `${at}: the search is the widest thing in the top bar`).toBe(true);
  // At its end Live, the bell and the avatar on one 28px line, the avatar 24px from the
  // window's edge. Outside a team (the teams list, New team), the avatar alone.
  const avatar = measured.end.at(-1);
  expect.soft(measured.end.map((element) => element.name), `${at}: Live, the bell and the avatar`).toEqual([
    ...(inTeam(page) ? [expect.stringMatching(/^(Live|Reconnecting)$/), expect.stringMatching(/^Notifications/)] : []),
    admin.name,
  ]);
  expect.soft(near(avatar?.right, line.right), `${at}: the avatar ends 24px from the window's edge`).toBe(true);
  for (const element of measured.end) {
    expect.soft(near(element.height, 28), `${at}: ${element.name} is 28px tall`).toBe(true);
    expect.soft(near(element.top, avatar!.top), `${at}: ${element.name} on the avatar's line`).toBe(true);
  }

  // The page header 24px under the top bar, between the content's lines.
  const header = measured.header;
  expect.soft(near(header?.top, barHeight + headerGap), `${at}: the page header 24px under the top bar (${header?.top}px)`).toBe(true);
  expect.soft(near(header?.left, line.left), `${at}: the page header starts on the content's left line`).toBe(true);
  expect.soft(near(header?.right, line.right), `${at}: the page header ends on the content's right line`).toBe(true);
  expect.soft(near(measured.title?.left, line.left), `${at}: the title on the content's left line`).toBe(true);
  if (measured.crumb) expect.soft(near(measured.crumb.left, line.left), `${at}: the crumb on the content's left line`).toBe(true);
  if (measured.lastAction) {
    expect.soft(near(measured.lastAction.right, line.right), `${at}: the last action on the content's right line`).toBe(true);
    expect.soft(near(measured.lastAction.right, avatar?.right ?? -1), `${at}: the last action under the avatar`).toBe(true);
    const middleOf = (box: { top: number; height: number }) => box.top + box.height / 2;
    expect
      .soft(Math.abs(middleOf(measured.actions!) - middleOf(measured.title ?? { top: -99, height: 0 })), `${at}: the actions on the title's line`)
      .toBeLessThanOrEqual(2);
  }
  expect.soft(measured.afterPrimary, `${at}: the primary action is rightmost, then only "⋯"`).toEqual(
    measured.afterPrimary.length ? ["More actions"] : [],
  );
  if (measured.tabs) expect.soft(near(measured.tabs.height, 36), `${at}: the tabs are a 36px track`).toBe(true);
  if (measured.next && measured.headerEnd !== undefined) {
    const gap = measured.next.top - measured.headerEnd;
    expect.soft(near(gap, headerGap), `${at}: 24px between the page header and what follows (${gap}px)`).toBe(true);
  }

  // Every card on the content's lines, 16px apart, the danger zone last.
  const { blocks, gaps, underDanger } = await blocksOf(page);
  checkEdges(at, blocks, edges);
  for (const { above, below, gap } of gaps) {
    expect.soft(near(gap, cardGap), `${at}: the ${below} 16px under the ${above} (${gap}px)`).toBe(true);
  }
  expect.soft(underDanger, `${at}: the danger zone is the last card`).toEqual([]);
  for (const column of measured.firstColumns) {
    expect.soft(near(column.text, column.card + 16), `${at}: a list's first column 16px inside its card`).toBe(true);
  }
  for (const panel of measured.panels) {
    expect.soft(near(panel.right, panel.padding), `${at}: the "${panel.title}" section's fields end at its padding`).toBe(true);
  }
  expect.soft(await tallRows(page), `${at}: every list row is one 44px line`).toEqual([]);

  // Only the top bar sticks: scrolled to the bottom, it stays at the top, and the page
  // header has gone up with the page.
  const scrolled = await page.evaluate(() => {
    const root = document.documentElement;
    if (root.scrollHeight <= root.clientHeight) return undefined; // nothing to scroll
    const top = (selector: string) =>
      [...document.querySelectorAll(selector)].find((element) => element.getClientRects().length > 0)?.getBoundingClientRect().top;
    const header = top("[data-page-header]");
    window.scrollTo({ top: root.scrollHeight, behavior: "instant" });
    const tops = { scrollY: window.scrollY, topBar: top("[data-top-bar]"), header, scrolledHeader: top("[data-page-header]") };
    window.scrollTo({ top: 0, behavior: "instant" });
    return tops;
  });
  if (scrolled && scrolled.scrollY > 0 && scrolled.header !== undefined) {
    expect.soft(near(scrolled.topBar, 0), `${at}: scrolled, the top bar stays at the top`).toBe(true);
    expect
      .soft(near(scrolled.scrolledHeader, scrolled.header - scrolled.scrollY), `${at}: scrolled, the page header scrolls away`)
      .toBe(true);
  }
}

/**
 * At 768px: the sidebar hidden, with the top bar's menu button at its start to open it,
 * in the middle of the same 58px bar, its icon over the title; each section's fields
 * under its title; every card still on the content's lines; nothing overflows sideways
 * (a wide list scrolls inside itself), and list rows stay one 44px line.
 */
async function checkNarrow(page: Page, name: string) {
  await page.setViewportSize({ width: narrow, height: 900 });
  // Charts and the shell's terminal follow their container's new size a frame later.
  await page
    .waitForFunction(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth, null, {
      timeout: 5_000,
    })
    .catch(() => {}); // measured, and reported, below
  const at = `${name} at ${narrow}px`;
  await expect.soft(sidebar(page), `${at}: the sidebar is hidden`).toBeHidden();
  const menu = topBar(page).getByRole("button", { name: "Open navigation" });
  await expect.soft(menu, `${at}: the top bar's menu button`).toBeVisible();
  await expect
    .soft(page.locator("[data-page-header]:visible").getByRole("button", { name: "Open navigation" }), `${at}: none in the page header`)
    .toHaveCount(0);
  // At the top bar's start: its icon on the content's left line, as the title below it.
  const starts = await page.evaluate(() => {
    const top = document.querySelector("[data-top-bar]")!.getBoundingClientRect();
    const button = document.querySelector('[data-top-bar] button[aria-label="Open navigation"]')?.getBoundingClientRect();
    const icon = document.querySelector('[data-top-bar] button[aria-label="Open navigation"] svg')?.getBoundingClientRect();
    const title = [...document.querySelectorAll("[data-page-header] h1")]
      .find((element) => element.getClientRects().length > 0)
      ?.getBoundingClientRect();
    return {
      top: top.left,
      height: top.height,
      // The menu button's middle, from the bar's top.
      button: button && button.top + button.height / 2 - top.top,
      icon: icon?.left,
      title: title?.left,
    };
  });
  // The same 58px bar, the menu button in its middle.
  expect.soft(near(starts.height, barHeight), `${at}: the top bar is ${barHeight}px`).toBe(true);
  expect.soft(near(starts.button, barHeight / 2), `${at}: the menu button in the middle of the top bar`).toBe(true);
  expect.soft(
    near(starts.icon, starts.top + inset),
    `${at}: the menu button at the top bar's start (its icon ${starts.icon}px, the bar's left ${starts.top}px)`,
  ).toBe(true);
  expect.soft(near(starts.icon, starts.title ?? -1), `${at}: its icon over the title`).toBe(true);
  const measured = await page.evaluate(() => {
    const shown = (element: Element) => element.getClientRects().length > 0;
    const describe = (element: Element) =>
      `<${element.tagName.toLowerCase()}> ${element.getAttribute("aria-label") ?? element.getAttribute("class")?.slice(0, 100)}`;
    const root = document.documentElement;
    const sections = [...document.querySelectorAll("main [data-form-section]")].filter(shown).map((section) => {
      const grid = section.firstElementChild!.getBoundingClientRect();
      const heading = section.querySelector("[data-form-section-heading]")!.getBoundingClientRect();
      const panel = section.querySelector("[data-form-panel]")!.getBoundingClientRect();
      return {
        title: section.getAttribute("aria-label"),
        stacked:
          panel.top >= heading.bottom - 1 && Math.abs(panel.left - grid.left) <= 1 && Math.abs(panel.right - grid.right) <= 1,
      };
    });
    const overflowing =
      root.scrollWidth > root.clientWidth
        ? [...document.querySelectorAll("body *")]
            .filter((element) => shown(element) && element.getBoundingClientRect().right > root.clientWidth + 1)
            .slice(0, 5)
            .map(describe)
        : [];
    return { sections, scrollWidth: root.scrollWidth, clientWidth: root.clientWidth, overflowing };
  });
  for (const section of measured.sections) {
    expect.soft(section.stacked, `${at}: the "${section.title}" section stacks`).toBe(true);
  }
  checkEdges(at, (await blocksOf(page)).blocks, await contentEdges(page));
  expect
    .soft(measured.scrollWidth, `${at}: nothing overflows sideways: ${measured.overflowing.join("; ")}`)
    .toBeLessThanOrEqual(measured.clientWidth);
  // No cell wraps: a wide list scrolls sideways inside itself, its rows still 44px.
  expect.soft(await tallRows(page), `${at}: every list row is one 44px line`).toEqual([]);
}
