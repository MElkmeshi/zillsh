import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { knownStatusWords, StatusGlyph, StatusPill, statusWords } from "./status-pill";

afterEach(cleanup);

/** Each word's tone, as today's status-pill.tsx gave it, and its glyph's shape (the design's table). */
const expected: Record<string, { tone: string; shape: string }> = {
  running: { tone: "good", shape: "filled" },
  succeeded: { tone: "good", shape: "filled" },
  ready: { tone: "good", shape: "filled" },
  applied: { tone: "good", shape: "filled" },
  creating: { tone: "warning", shape: "busy" },
  updating: { tone: "warning", shape: "busy" },
  bootstrapping: { tone: "warning", shape: "busy" },
  queued: { tone: "warning", shape: "queued" },
  removing: { tone: "warning", shape: "busy" },
  stopped: { tone: "neutral", shape: "stopped" },
  restoring: { tone: "warning", shape: "busy" },
  "backing up": { tone: "warning", shape: "busy" },
  preparing: { tone: "warning", shape: "busy" },
  "in progress": { tone: "warning", shape: "busy" },
  applying: { tone: "warning", shape: "busy" },
  failed: { tone: "critical", shape: "failed" },
  unreachable: { tone: "critical", shape: "unreachable" },
  "update failed": { tone: "critical", shape: "failed" },
  "instance failed": { tone: "critical", shape: "failed" },
  "backup overdue": { tone: "warning", shape: "attention" },
  "bootstrap failed": { tone: "critical", shape: "failed" },
  "disk over 90 %": { tone: "warning", shape: "attention" },
  "memory over 90 %": { tone: "warning", shape: "attention" },
  issued: { tone: "good", shape: "filled" },
  "renewal failed": { tone: "warning", shape: "attention" },
  expiring: { tone: "warning", shape: "attention" },
  "points here": { tone: "good", shape: "filled" },
  "doesn't reach this instance": { tone: "critical", shape: "failed" },
  "not found in dns": { tone: "critical", shape: "failed" },
  "private address": { tone: "warning", shape: "attention" },
  "check failed": { tone: "warning", shape: "attention" },
  "behind cloudflare's proxy": { tone: "warning", shape: "attention" },
  checking: { tone: "neutral", shape: "busy" },
  "setting up": { tone: "warning", shape: "busy" },
  untested: { tone: "warning", shape: "attention" },
};

/** "Backing up" from "backing up": words show capitalized, as statusWords has them. */
const shown = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** Each tone's word color: a good word is Ink, its glyph still green (the owner, 2026-12-14). */
const wordColor: Record<string, string> = {
  good: "text-foreground",
  warning: "text-status-warning-text",
  critical: "text-status-critical-text",
  neutral: "text-status-neutral-text",
};

function look(word: string) {
  render(<StatusPill status={word} />);
  const pill = screen.getByText(word).closest("[data-status]") as HTMLElement;
  const glyph = pill.querySelector("svg")!;
  const classes = pill.className.split(/\s+/);
  return {
    pill,
    tone: Object.keys(wordColor).find((tone) => classes.includes(wordColor[tone])),
    glyphTone: glyph.getAttribute("class")?.match(/text-status-(\w+)(?:\s|$)/)?.[1],
    shape: glyph.getAttribute("data-shape"),
  };
}

test("every word status-pill.tsx knows: a glyph of its kind's shape and the word, in its tone's color, in a round untinted pill", () => {
  expect([...knownStatusWords].sort()).toEqual(Object.keys(expected).sort());
  for (const word of knownStatusWords) {
    const { pill, tone, glyphTone, shape } = look(shown(word));
    expect([word, tone, glyphTone, shape]).toEqual([word, expected[word].tone, expected[word].tone, expected[word].shape]);
    expect(pill.textContent).toBe(shown(word));
    // A round, Line-bordered pill, 24px tall, on Paper: no tinted surface, so the word and glyph carry the tone.
    expect(pill.className.split(" ")).toEqual(expect.arrayContaining(["h-6", "rounded-full", "border", "bg-card"]));
    expect(pill.className).not.toMatch(/bg-status-|bg-tag-/);
    // The glyph is decoration: the word says it.
    expect(pill.querySelector("svg")!.getAttribute("aria-hidden")).toBe("true");
    cleanup();
  }
});

test("each kind of status has a shape of its own, so none depends on color", () => {
  const shapes = new Set(Object.values(expected).map(({ shape }) => shape));
  expect(shapes).toEqual(new Set(["filled", "busy", "queued", "failed", "unreachable", "attention", "stopped"]));
  const drawings = new Set<string>();
  for (const shape of [...shapes, "hollow"]) {
    const word = Object.keys(expected).find((key) => expected[key].shape === shape) ?? "new";
    render(<StatusPill status={shown(word)} />);
    drawings.add(document.querySelector("[data-status] svg")!.innerHTML);
    cleanup();
  }
  expect(drawings.size).toBe(8);
});

test("a stopped instance is grey, with a stop glyph of its own, unlike a hollow New", () => {
  expect(look(statusWords.instance.stopped)).toMatchObject({ tone: "neutral", shape: "stopped" });
  expect(document.querySelector("[data-status] svg rect")).not.toBeNull();
});

test("a word not listed, such as New, is grey with a hollow circle", () => {
  expect(look(statusWords.server.new)).toMatchObject({ tone: "neutral", shape: "hollow" });
  cleanup();
  expect(look("Something new")).toMatchObject({ tone: "neutral", shape: "hollow" });
});

test("busy statuses turn, and nothing else moves; reduced motion stills them (globals.css)", () => {
  for (const word of [
    statusWords.instance.creating,
    statusWords.server.creating,
    statusWords.settings.pending,
    statusWords.backup.running,
  ]) {
    const { pill, shape } = look(word);
    expect(shape).toBe("busy");
    expect(pill.querySelector(".animate-status-turn")).not.toBeNull();
    cleanup();
  }
  const { pill } = look(statusWords.instance.running);
  expect(pill.querySelector("[class*='animate']")).toBeNull();
});

test("a label shows other words with the status's look: an issued certificate's expiry", () => {
  render(<StatusPill status={statusWords.certificate.issued} label="Expires Mar 12, 2027" />);
  const pill = screen.getByText("Expires Mar 12, 2027").closest("[data-status]") as HTMLElement;
  expect(pill.textContent).toBe("Expires Mar 12, 2027");
  expect(pill.className).toContain("text-foreground");
  expect(pill.querySelector("svg")!.getAttribute("data-shape")).toBe("filled");
});

test("a good word is Ink and its glyph green, so it doesn't read as a green link beside it", () => {
  const { pill } = look(statusWords.instance.running);
  expect(pill.className).toContain("text-foreground");
  expect(pill.className).not.toContain("text-status-good-text");
  expect(pill.querySelector("svg")!.getAttribute("class")).toContain("text-status-good");
});

test("StatusGlyph: the glyph alone, named by the word, with the word as its tooltip", () => {
  render(<StatusGlyph status="Unreachable" />);
  const glyph = screen.getByRole("img", { name: "Unreachable" });
  expect(glyph.getAttribute("title")).toBe("Unreachable");
  expect(glyph.textContent).toBe("");
  expect(glyph.querySelector("svg")!.getAttribute("data-shape")).toBe("unreachable");
  expect(glyph.querySelector("svg")!.getAttribute("class")).toContain("text-status-critical");
  cleanup();

  render(<StatusGlyph status="Failed" />);
  expect(screen.getByRole("img", { name: "Failed" }).querySelector("svg")!.getAttribute("data-shape")).toBe("failed");
});
