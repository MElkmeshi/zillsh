import { expect, test } from "vitest";
import { runFailure } from "./run-failure";

test("the failed task's name and the first line of its message", () => {
  const log = [
    "TASK [odoo_instance : Fetch the repositories] ****",
    "ok: [testserver]",
    "TASK [odoo_instance : Check out each repository] ****",
    'fatal: [testserver]: FAILED! => {"changed": false, "cmd": ["/usr/bin/git", "fetch"], "msg": "Failed to download remote objects and refs:  fatal: \'/srv/git/sample_addons.git\' does not appear to be a git repository\\nfatal: Could not read from remote repository."}',
    "",
    "PLAY RECAP *********",
    "testserver : ok=3 changed=0 unreachable=0 failed=1",
  ].join("\n");
  expect(runFailure(log)).toEqual({
    step: "Check out each repository",
    error: "Failed to download remote objects and refs:  fatal: '/srv/git/sample_addons.git' does not appear to be a git repository",
  });
});

test("an unreachable host, at Gathering Facts", () => {
  const log = [
    "PLAY [Bootstrap] ****",
    "TASK [Gathering Facts] ****",
    'fatal: [testserver]: UNREACHABLE! => {"changed": false, "msg": "Failed to connect to the host via ssh: ubuntu@testserver: Permission denied (publickey,password).", "unreachable": true}',
  ].join("\n");
  expect(runFailure(log)).toEqual({
    step: "Gathering Facts",
    error: "Failed to connect to the host via ssh: ubuntu@testserver: Permission denied (publickey,password).",
  });
});

test("the last failure, not an ignored or a rescued one; a pretty-printed result; a message as lines", () => {
  const log = [
    "TASK [Probe] ****",
    'fatal: [h]: FAILED! => {"changed": false, "msg": "probe failed"}',
    "...ignoring",
    "TASK [odoo_instance : Start Odoo] ****",
    'fatal: [h]: FAILED! => {"changed": false, "msg": "Status code was -1"}',
    "RUNNING HANDLER [odoo_instance : Report that Odoo did not start] ****",
    "fatal: [h]: FAILED! => {",
    '    "changed": false,',
    '    "msg": ["Odoo did not answer on port 8100.", "ValueError: invalid literal"]',
    "}",
  ].join("\n");
  expect(runFailure(log)).toEqual({ step: "Report that Odoo did not start", error: "Odoo did not answer on port 8100." });
});

test("a command's generic message gives way to the end of its stderr", () => {
  const log = [
    "TASK [odoo_instance : Install the Python packages] ****",
    'fatal: [h]: FAILED! => {"changed": true, "msg": "non-zero return code", "rc": 1, "stderr": "Resolving...\\n  × No solution found: tabulate==99 does not exist\\n"}',
  ].join("\n");
  expect(runFailure(log)).toEqual({
    step: "Install the Python packages",
    error: "× No solution found: tabulate==99 does not exist",
  });
});

test("Zillsh's own lines, then the log itself", () => {
  expect(runFailure("x\nInterrupted: Zillsh restarted during this run\n")).toEqual({
    step: null,
    error: "Interrupted: Zillsh restarted during this run",
  });
  expect(runFailure("TASK [Copy] ***\nfatal: [h]: FAILED! => {\"changed\": false}")).toEqual({
    step: "Copy",
    error: "The task failed: see the log.",
  });
  expect(runFailure("")).toEqual({ step: null, error: "The run failed: see its log." });
});
