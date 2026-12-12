import {
  CURSOR,
  cutLine,
  downloadCommand,
  GREP_MAX,
  logCommand,
  logFailure,
  parseLog,
} from './journal.js';

const cursor =
  's=01a4cf9efcf54d1fa0dd934aec725335;i=ffb;b=25ce429ca4984731800bc7fab3b074db;m=5b57a69a1;t=6627711493f85;x=b00f1ca42bc21dd5';

describe("an instance's log", () => {
  it('reads the newest lines backwards, with the cursor of the oldest', () => {
    expect(logCommand('k3x9m2pa', { lines: 200 })).toEqual([
      'sudo',
      '-n',
      'journalctl',
      '-u',
      'zill-odoo@k3x9m2pa.service',
      '-q',
      '--reverse',
      '-n',
      '200',
      '--show-cursor',
      '--no-pager',
      '-o',
      'short-iso',
    ]);
  });

  it('passes the cursor and the search text as one argument each, never through a shell', () => {
    const grep = `x'; rm -rf / #$(id)`;
    const command = logCommand('k3x9m2pa', {
      lines: 2000,
      before: cursor,
      grep,
    });
    expect(command).toContain(`--after-cursor=${cursor}`);
    expect(command).toContain(`--grep=${grep}`);
    expect(command).not.toContain('sh');
    expect(command).not.toContain('-c');
    expect(command.filter((arg) => arg.includes('rm -rf'))).toHaveLength(1);
  });

  it('refuses what the request validation refuses', () => {
    const q = { lines: 200 };
    expect(() => logCommand('k3x9m2pa', { lines: 0 })).toThrow();
    expect(() => logCommand('k3x9m2pa', { lines: 2001 })).toThrow();
    expect(() => logCommand('k3x9m2pa', { lines: 1.5 })).toThrow();
    expect(() => logCommand('K3X9M2PA', q)).toThrow();
    expect(() => logCommand('k3x9m2pa', { ...q, grep: '' })).toThrow();
    expect(() =>
      logCommand('k3x9m2pa', { ...q, grep: 'a'.repeat(GREP_MAX + 1) }),
    ).toThrow();
    expect(
      logCommand('k3x9m2pa', { ...q, grep: 'a'.repeat(GREP_MAX) }),
    ).toContain(`--grep=${'a'.repeat(GREP_MAX)}`);
    expect(() => logCommand('k3x9m2pa', { ...q, grep: 'a\nb' })).toThrow();
    expect(() =>
      logCommand('k3x9m2pa', { ...q, before: `${cursor};y=1` }),
    ).toThrow();
    expect(() =>
      logCommand('k3x9m2pa', { ...q, before: '--grep=x' }),
    ).toThrow();
    expect(CURSOR.test(cursor)).toBe(true);
  });

  it('downloads a range since its start, and nothing else', () => {
    expect(downloadCommand('k3x9m2pa', '24h')).toEqual([
      'sudo',
      '-n',
      'journalctl',
      '-u',
      'zill-odoo@k3x9m2pa.service',
      '-q',
      '--since=-24h',
      '--no-pager',
      '-o',
      'short-iso',
    ]);
    expect(downloadCommand('k3x9m2pa', '7d')).toContain('--since=-7d');
    expect(() => downloadCommand('k3x9m2pa', '30d' as '7d')).toThrow();
    expect(cutLine('7d')).toContain('stopped at 50 MB');
  });

  it('turns the output oldest first, keeping an entry with its lines', () => {
    const out = [
      '2026-12-13T10:00:03+00:00 box odoo[1]: third',
      '2026-12-13T10:00:02+00:00 box odoo[1]: Traceback:',
      '                                         File "x.py"',
      '2026-12-13T10:00:01+00:00 box odoo[1]: first',
      `-- cursor: ${cursor}`,
      '',
    ].join('\n');
    expect(parseLog(out, 3)).toEqual({
      lines: [
        '2026-12-13T10:00:01+00:00 box odoo[1]: first',
        '2026-12-13T10:00:02+00:00 box odoo[1]: Traceback:',
        '                                         File "x.py"',
        '2026-12-13T10:00:03+00:00 box odoo[1]: third',
      ],
      cursor,
    });
    // Fewer than asked: nothing older is left.
    expect(parseLog(out, 4).cursor).toBeNull();
    expect(parseLog('', 200)).toEqual({ lines: [], cursor: null });
  });

  it("tells no match, a bad pattern and a bad cursor from the server's failures", () => {
    expect(logFailure({ exitCode: 1, stderr: '' })).toBe('empty');
    expect(
      logFailure({
        exitCode: 1,
        stderr: 'Bad pattern "(": missing closing parenthesis\n',
      }),
    ).toEqual({
      badRequest:
        'grep is not a valid regular expression: Bad pattern "(": missing closing parenthesis',
    });
    expect(
      logFailure({
        exitCode: 1,
        stderr: 'Failed to seek to cursor: Invalid argument',
      }),
    ).toEqual({ badRequest: "before is not a cursor of this instance's log" });
    expect(logFailure({ exitCode: 255, stderr: 'Connection refused' })).toBe(
      'unavailable',
    );
    expect(logFailure({ exitCode: null, stderr: '' })).toBe('unavailable');
  });
});
