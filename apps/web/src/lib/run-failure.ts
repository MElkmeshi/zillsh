/**
 * Where and why a failed run stopped, read from its log as Ansible prints it:
 * the step, the playbook task that failed, and the first line of its message.
 * The API gives neither (only `currentStep`, while a run runs), so this reads
 * the log the way the engine's run-error.ts does for alerts.
 */
export type RunFailure = {
  /** The task's name, or null when no task failed (Zillsh stopped the run itself). */
  step: string | null;
  /** The first line of the failure's message. */
  error: string;
};

/** How much of a log's end to read: a failed task's message is near it. */
export const FAILURE_TAIL = 64 * 1024;

// fatal: [host]: FAILED! => {"msg": "…"}, or UNREACHABLE!, on one line of JSON by default.
const FATAL = /^fatal: \[[^\]]*\]: (?:FAILED|UNREACHABLE)! => (.*)$/;
// "TASK [role : Task name] ***", "TASK [Task name] ***", or a handler.
const TASK = /^(?:TASK|RUNNING HANDLER) \[(?:[\w-]+ : )?(.+?)\]/;
// Zillsh's own lines, when it stopped the run without a failed task.
const ZILLSH = [
  "Zillsh could not run the playbook: ",
  "Zillsh: ",
  "Interrupted: ",
  "Stopped: ",
  "Could not start ansible-playbook",
  "Could not queue the job",
];
const GENERIC = new Set(["non-zero return code", "MODULE FAILURE"]);

const firstLine = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .find(Boolean);

/** The message of a failed task's result: its `msg`, or for a command, the end of what it printed to stderr. */
function messageOf(result: unknown): string | undefined {
  const { msg, stderr } = (result ?? {}) as { msg?: unknown; stderr?: unknown };
  const message = typeof msg === "string" ? msg : Array.isArray(msg) ? msg.map(String).join("\n") : undefined;
  if (message && !GENERIC.has(firstLine(message) ?? "")) return firstLine(message);
  const lastError = typeof stderr === "string" ? stderr.trim().split("\n").at(-1)?.trim() : undefined;
  return lastError || (message && firstLine(message));
}

/** The JSON after "=>", on its line or pretty-printed over the next ones; the index of its last line. */
function resultAt(lines: string[], at: number, start: string): { result: unknown; end: number } | undefined {
  for (let end = at; end < Math.min(lines.length, at + 400); end++) {
    try {
      return { result: JSON.parse([start, ...lines.slice(at + 1, end + 1)].join("\n")), end };
    } catch {
      // not complete yet: take one more line
    }
  }
  return undefined;
}

/** The line of the task ("TASK [role : Task name] ***") at or before line `at`, or -1. */
function taskBefore(lines: string[], at: number): number {
  for (let i = at; i >= 0; i--) if (TASK.test(lines[i])) return i;
  return -1;
}

function stepBefore(lines: string[], at: number): string | null {
  const task = taskBefore(lines, at);
  return task < 0 ? null : (TASK.exec(lines[task])?.[1] ?? null);
}

/** A failure the playbook ignores is not why it stopped. */
const ignored = (lines: string[], parsed: { end: number } | undefined) =>
  !!parsed && lines[parsed.end + 1]?.trim() === "...ignoring";

const isZillsh = (line: string) => ZILLSH.some((start) => line.startsWith(start));

/** The last failure in a failed run's log (or its end, FAILURE_TAIL). */
export function runFailure(log: string): RunFailure {
  const lines = log.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const fatal = FATAL.exec(lines[i]);
    if (fatal) {
      const parsed = resultAt(lines, i, fatal[1]);
      if (ignored(lines, parsed)) continue;
      return {
        step: stepBefore(lines, i),
        error: (parsed && messageOf(parsed.result)) ?? "The task failed: see the log.",
      };
    }
    if (isZillsh(lines[i])) return { step: null, error: lines[i].trim() };
  }
  return { step: null, error: "The run failed: see its log." };
}

/**
 * Where a failed run's failure starts in its log, as an index into it: the line
 * of the task that failed ("TASK [backup : Report a storage that cannot be
 * reached] ***"), its error and fatal lines under it; the fatal line, with no
 * task before it; else, when no task failed, Zillsh's last line of its own.
 * Undefined when the log has none of them. A failed run's log opens there
 * (T-116), rather than at its top, or at an end where PLAY RECAP and a hint of
 * Zillsh's may have pushed the error out of view.
 */
export function failureStart(log: string): number | undefined {
  const lines = log.split("\n");
  let start = -1;
  for (let i = lines.length - 1; i >= 0 && start < 0; i--) {
    const fatal = FATAL.exec(lines[i]);
    if (!fatal || ignored(lines, resultAt(lines, i, fatal[1]))) continue;
    const task = taskBefore(lines, i);
    start = task < 0 ? i : task;
  }
  if (start < 0) start = lines.findLastIndex(isZillsh);
  if (start < 0) return undefined;
  return lines.slice(0, start).reduce((at, line) => at + line.length + 1, 0);
}

/**
 * Why a `server_create` run failed (M23): its last `Zillsh:` line, "Zillsh:
 * creating the machine failed: Hetzner has no cax21 left in hel1 for now: …",
 * without "Zillsh: " and starting with a capital, since the step leads it.
 */
export function creationError(log: string): string {
  const error = runFailure(log).error.replace(/^Zillsh: /, "");
  return error.charAt(0).toUpperCase() + error.slice(1);
}
