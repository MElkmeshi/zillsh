import { expect, test } from "vitest";
import { creationError, failureStart, runFailure } from "./run-failure";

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

test("a failed creation at a provider: its last Zillsh line, without the prefix, from a capital", () => {
  const log = [
    "Zillsh: creating server web-2 at Hetzner: cax21 in hel1, Ubuntu 24.04.",
    "Zillsh: creating the firewall web-2, which lets in only SSH (22), HTTP (80) and HTTPS (443).",
    "Zillsh: Hetzner created the firewall 2000001.",
    "Zillsh: creating the machine, with Zillsh's key for root and the host key Zillsh made.",
    "Zillsh: creating the machine failed: Hetzner has no cax21 left in hel1 for now: try another size or region",
    "",
  ].join("\n");
  expect(creationError(log)).toBe(
    "Creating the machine failed: Hetzner has no cax21 left in hel1 for now: try another size or region",
  );
});

// The end of a backup to a server folder that its server can't reach (the owner, v0.13.0).
const refusedBackup = [
  "TASK [backup : Check the backup storage can be reached] ************************",
  "ok: [server]",
  "",
  "TASK [backup : Report a storage that cannot be reached] ************************",
  "[ERROR]: Task failed: Action failed: Could not reach SFTP storage zillsh-backup@host.docker.internal:22: NewFs: couldn't connect SSH",
  "Origin: /opt/zill/ansible/roles/backup/tasks/backup.yml:26:7",
  "",
  'fatal: [server]: FAILED! => {"changed": false, "msg": "Could not reach SFTP storage zillsh-backup@host.docker.internal:22: NewFs: couldn\'t connect SSH"}',
  "",
  "TASK [backup : Remove the storage credentials] *********************************",
  "changed: [server]",
  "",
  "PLAY RECAP *********************************************************************",
  "server                     : ok=13   changed=5    unreachable=0    failed=1    skipped=2    rescued=0    ignored=0",
  "",
  "Zillsh: this backup goes over SFTP to the folder on server localhost, at host.docker.internal port 22.",
  "",
].join("\n");

test("a failed run's log starts its failure at the failed task's line, before its error, PLAY RECAP and Zillsh's hint", () => {
  const start = failureStart(refusedBackup)!;
  expect(refusedBackup.slice(start).split("\n")[0]).toBe(
    "TASK [backup : Report a storage that cannot be reached] ************************",
  );
  // The step and error the banner shows are still Zillsh's hint, the log's last word.
  expect(runFailure(refusedBackup).step).toBeNull();
});

test("an ignored failure is passed over; a fatal with no task before it, or only Zillsh's lines, start there", () => {
  const ignoredThenFailed = [
    "TASK [Probe] ****",
    'fatal: [h]: FAILED! => {"changed": false, "msg": "probe failed"}',
    "...ignoring",
    "TASK [odoo_instance : Start Odoo] ****",
    'fatal: [h]: FAILED! => {"changed": false, "msg": "Status code was -1"}',
    "PLAY RECAP ****",
  ].join("\n");
  expect(ignoredThenFailed.slice(failureStart(ignoredThenFailed)).split("\n")[0]).toBe("TASK [odoo_instance : Start Odoo] ****");

  const bare = 'PLAY [x] ****\nfatal: [h]: UNREACHABLE! => {"msg": "no route"}\n';
  expect(failureStart(bare)).toBe("PLAY [x] ****\n".length);

  const stopped = "Zillsh: creating the machine.\nZillsh: creating the machine failed: no cax21 left\n";
  expect(stopped.slice(failureStart(stopped))).toBe("Zillsh: creating the machine failed: no cax21 left\n");

  expect(failureStart("PLAY [x] ****\nok: [h]\n")).toBeUndefined();
});
