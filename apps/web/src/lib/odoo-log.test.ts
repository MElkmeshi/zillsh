import { expect, test } from "vitest";
import { newLines, nextError, parseLines, showsAt, startsError, type Level } from "./odoo-log";

// Lines as journalctl prints them in short-iso, Odoo's own format after the prefix.
const odoo = (level: string, message: string, pid = 4242) =>
  `2026-12-13T05:22:52+00:00 web-1 odoo[${pid}]: 2026-12-13 05:22:52,123 ${pid} ${level} zill_k3x9m2pa ${message}`;
const plain = (message: string, source = "odoo[4242]") => `2026-12-13T05:22:52+00:00 web-1 ${source}: ${message}`;

test("each line's level comes from Odoo's level word, which is located to be colored", () => {
  const lines = [
    odoo("DEBUG", "odoo.modules.loading: loading 1 modules..."),
    odoo("INFO", 'werkzeug: 127.0.0.1 - - "GET /web/login HTTP/1.0" 200 -'),
    odoo("WARNING", "odoo.addons.base.models.ir_ui_view: Error-prone use of @class"),
    odoo("ERROR", "odoo.http: Exception during request handling."),
    odoo("CRITICAL", "odoo.service.server: Failed to initialize database"),
  ];
  const parsed = parseLines(lines);
  expect(parsed.map((line) => line.level)).toEqual(["debug", "info", "warning", "error", "error"]);
  const [debug, , warning] = parsed;
  expect(debug.text.slice(debug.word!.start, debug.word!.end)).toBe("DEBUG");
  expect(warning.text.slice(warning.word!.start, warning.word!.end)).toBe("WARNING");
});

test("a traceback's lines take the level of the record they follow, from the same process only", () => {
  const parsed = parseLines([
    odoo("ERROR", "odoo.http: Exception during request handling."),
    plain("Traceback (most recent call last):"),
    plain('  File "/opt/zill/src/17.0/odoo/odoo/http.py", line 2190, in __call__'),
    plain("AttributeError: The method 'zillsh' does not exist on the model 'res.partner'"),
    plain("Stopping zill-odoo@k3x9m2pa.service - Odoo instance k3x9m2pa...", "systemd[1]"),
    plain("A line of another process", "odoo[999]"),
  ]);
  expect(parsed.map((line) => line.level)).toEqual(["error", "error", "error", "error", null, null]);
  // Only the record's first line has the word, and starts an error to jump to.
  expect(parsed.map(startsError)).toEqual([true, false, false, false, false, false]);
});

test("a journal entry's own continuation, indented without a prefix, continues its record", () => {
  const parsed = parseLines([odoo("WARNING", "odoo.models: two lines"), "    the second line", plain("Unrelated")]);
  expect(parsed.map((line) => line.level)).toEqual(["warning", "warning", "warning"]);
  expect(parseLines(["    an indented first line", "unindented"]).map((line) => line.level)).toEqual([null, null]);
});

test("the level filter shows a level and the louder ones; a line without a level counts as info", () => {
  const [debug, info, warning, error, none] = parseLines([
    odoo("DEBUG", "a"),
    odoo("INFO", "b"),
    odoo("WARNING", "c"),
    odoo("ERROR", "d"),
    plain("Started zill-odoo@k3x9m2pa.service", "systemd[1]"),
  ]);
  const at = (least: Level) => [debug, info, warning, error, none].map((line) => showsAt(line, least));
  expect(at("debug")).toEqual([true, true, true, true, true]);
  expect(at("info")).toEqual([false, true, true, true, true]);
  expect(at("warning")).toEqual([false, false, true, true, false]);
  expect(at("error")).toEqual([false, false, false, true, false]);
});

test("jumps go to the next or previous error, around the ends; from the end of the log, up is the newest", () => {
  expect(nextError(0, null, false)).toBeNull();
  expect(nextError(3, null, true)).toBe(2);
  expect(nextError(3, null, false)).toBe(0);
  expect(nextError(3, 2, true)).toBe(1);
  expect(nextError(3, 0, true)).toBe(2);
  expect(nextError(3, 1, false)).toBe(2);
  expect(nextError(3, 2, false)).toBe(0);
});

test("a newer page adds only the lines after those shown; nothing new adds nothing", () => {
  expect(newLines(["a", "b", "c"], ["b", "c", "d", "e"])).toEqual(["d", "e"]);
  expect(newLines(["a", "b", "c"], ["a", "b", "c"])).toEqual([]);
  expect(newLines(["a", "b", "c"], [])).toEqual([]);
  // The longest meeting wins, so a repeated line isn't taken for it.
  expect(newLines(["x", "a", "a"], ["a", "a", "b"])).toEqual(["b"]);
});

test("a page that doesn't meet the lines shown, or the first one, replaces them", () => {
  expect(newLines(["a", "b"], ["c", "d"])).toBeNull();
  expect(newLines([], ["a"])).toBeNull();
});
