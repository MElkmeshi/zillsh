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

function stepBefore(lines: string[], at: number): string | null {
  for (let i = at; i >= 0; i--) {
    const task = TASK.exec(lines[i]);
    if (task) return task[1];
  }
  return null;
}

/** The last failure in a failed run's log (or its end, FAILURE_TAIL). */
export function runFailure(log: string): RunFailure {
  const lines = log.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const fatal = FATAL.exec(lines[i]);
    if (fatal) {
      const parsed = resultAt(lines, i, fatal[1]);
      // A failure the playbook ignores is not why it stopped.
      if (parsed && lines[parsed.end + 1]?.trim() === "...ignoring") continue;
      return {
        step: stepBefore(lines, i),
        error: (parsed && messageOf(parsed.result)) ?? "The task failed: see the log.",
      };
    }
    if (ZILLSH.some((start) => lines[i].startsWith(start))) return { step: null, error: lines[i].trim() };
  }
  return { step: null, error: "The run failed: see its log." };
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
