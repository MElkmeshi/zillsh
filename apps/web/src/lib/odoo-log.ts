// Reading an instance's Odoo log as the Logs tab shows it (decision 0010, point 6):
// each line's level, from Odoo's own level word; the errors to jump between; and
// how a newer page of the log joins the lines already shown. Pure, so tested alone.

/** Odoo's levels, quietest first; CRITICAL counts as an error. */
export type Level = "debug" | "info" | "warning" | "error";

export const levels: Level[] = ["debug", "info", "warning", "error"];

const rank: Record<Level, number> = { debug: 0, info: 1, warning: 2, error: 3 };

const fromWord: Record<string, Level> = {
  DEBUG: "debug",
  INFO: "info",
  WARNING: "warning",
  ERROR: "error",
  CRITICAL: "error",
};

/**
 * Odoo's level word, after its own time (with milliseconds) and process id:
 * "2026-12-13 05:22:52,123 4242 ERROR zill_k3x9m2pa odoo.http: …".
 */
const LEVEL = /\d{2}:\d{2}:\d{2},\d{3} \d+ (DEBUG|INFO|WARNING|ERROR|CRITICAL) /;

/** The journal's prefix in short-iso: "2026-12-13T05:22:52+00:00 web-1 odoo[4242]: …"; its process. */
const SOURCE = /^\S+\s+\S+\s+([^\s:]+\[\d+\]):/;

export type ParsedLine = {
  text: string;
  /**
   * Its level: its own word's, or that of the record it continues (a
   * traceback's lines, from the same process); null when neither, such as
   * systemd's own lines.
   */
  level: Level | null;
  /** Where its own level word is, to color it; null when it has none. */
  word: { start: number; end: number } | null;
};

/** Each line's level, oldest line first, as the API gives them. */
export function parseLines(lines: string[]): ParsedLine[] {
  let record: { level: Level; source: string | null } | null = null;
  return lines.map((text) => {
    const match = LEVEL.exec(text);
    const source = SOURCE.exec(text)?.[1] ?? null;
    if (match) {
      const level = fromWord[match[1]];
      const start = match.index + match[0].length - match[1].length - 1;
      record = { level, source };
      return { text, level, word: { start, end: start + match[1].length } };
    }
    // A journal entry's own continuation (indented, without a prefix), or a line of
    // the same process right after a record: its traceback.
    const continued = record && (source === null ? /^\s/.test(text) : source === record.source) ? record : null;
    record = continued;
    return { text, level: continued?.level ?? null, word: null };
  });
}

/**
 * Whether a line shows at the level filter `least`: its level or a louder one.
 * A line without a level counts as info.
 */
export const showsAt = (line: ParsedLine, least: Level) => rank[line.level ?? "info"] >= rank[least];

/** Whether a line starts an error: its own word is ERROR or CRITICAL. Jumps go to these. */
export const startsError = (line: ParsedLine) => line.word !== null && line.level === "error";

/**
 * The error to go to among `count`, from `current` (an index among them, or
 * null for the end of the log, where it follows): the next one down, or with
 * `back` the one up, around the ends as a search does. Null without errors.
 */
export function nextError(count: number, current: number | null, back: boolean): number | null {
  if (count === 0) return null;
  if (current === null) return back ? count - 1 : 0;
  return (current + (back ? -1 : 1) + count) % count;
}

/**
 * The lines of `page`, the log's newest, that come after `shown`: where the
 * page's first lines are the last ones shown, the rest is new. An empty list
 * when nothing is; null when they don't meet (more lines came than a page
 * holds, or nothing was shown yet), so the page replaces what is shown.
 */
export function newLines(shown: string[], page: string[]): string[] | null {
  if (shown.length === 0) return null;
  if (page.length === 0) return [];
  for (let overlap = Math.min(shown.length, page.length); overlap > 0; overlap--) {
    const from = shown.length - overlap;
    let meets = true;
    for (let index = 0; index < overlap; index++) {
      if (shown[from + index] !== page[index]) {
        meets = false;
        break;
      }
    }
    if (meets) return page.slice(overlap);
  }
  return null;
}
