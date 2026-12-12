// Runs one fixed command on a server over SSH, as the management user, with
// the server's key and trusted host key. Callers build the command from
// constants and checked values only (an instance id, a number).
import { spawn as nodeSpawn } from 'node:child_process';
import type { Writable } from 'node:stream';
import type { Target } from '../ansible/ansible-runner.js';
import { shellQuote, sshFiles } from './ssh-files.js';

export interface ExecResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

const MAX_OUTPUT = 8 * 1024 * 1024;

export class SshExec {
  constructor(private readonly spawn: typeof nodeSpawn = nodeSpawn) {}

  async run(
    target: Target,
    command: string[],
    { timeoutMs = 30_000 } = {},
  ): Promise<ExecResult> {
    const files = await sshFiles(target);
    try {
      return await new Promise<ExecResult>((resolve, reject) => {
        const child = this.spawn(
          'ssh',
          [...files.args, command.map(shellQuote).join(' ')],
          {
            stdio: ['ignore', 'pipe', 'pipe'],
            env: { PATH: process.env.PATH, HOME: process.env.HOME },
          },
        );
        const out: Buffer[] = [];
        const err: Buffer[] = [];
        let size = 0;
        const collect = (into: Buffer[]) => (chunk: Buffer) => {
          size += chunk.length;
          if (size <= MAX_OUTPUT) into.push(chunk);
        };
        child.stdout?.on('data', collect(out));
        child.stderr?.on('data', collect(err));
        const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
        child.on('error', (error) => {
          clearTimeout(timer);
          reject(error);
        });
        child.on('close', (exitCode) => {
          clearTimeout(timer);
          resolve({
            exitCode,
            stdout: Buffer.concat(out).toString('utf8'),
            stderr: Buffer.concat(err).toString('utf8'),
          });
        });
      });
    } finally {
      await files.cleanup();
    }
  }

  /**
   * Runs a command and writes its output to `out` as it comes, waiting when
   * `out` is full, up to `maxBytes`: past them (`cut`), after `timeoutMs`, or
   * when `out` closes first (the client went away), the command is killed,
   * and its exit code is null. Resolves when it ended; `out` is left open.
   */
  async stream(
    target: Target,
    command: string[],
    out: Writable,
    { maxBytes, timeoutMs = 300_000 }: { maxBytes: number; timeoutMs?: number },
  ): Promise<{ exitCode: number | null; cut: boolean; stderr: string }> {
    const files = await sshFiles(target);
    try {
      return await new Promise((resolve, reject) => {
        const child = this.spawn(
          'ssh',
          [...files.args, command.map(shellQuote).join(' ')],
          {
            stdio: ['ignore', 'pipe', 'pipe'],
            env: { PATH: process.env.PATH, HOME: process.env.HOME },
          },
        );
        let sent = 0;
        let cut = false;
        let stderr = '';
        const stop = () => child.kill('SIGKILL');
        child.stdout?.on('data', (chunk: Buffer) => {
          if (cut) return;
          const room = maxBytes - sent;
          if (chunk.length > room) {
            cut = true;
            chunk = chunk.subarray(0, room);
            stop();
          }
          sent += chunk.length;
          if (!out.write(chunk)) {
            child.stdout?.pause();
            out.once('drain', () => child.stdout?.resume());
          }
        });
        child.stderr?.on('data', (chunk: Buffer) => {
          if (stderr.length < 64 * 1024) stderr += chunk.toString('utf8');
        });
        out.once('close', stop);
        const timer = setTimeout(stop, timeoutMs);
        child.on('error', (error) => {
          clearTimeout(timer);
          out.off('close', stop);
          reject(error);
        });
        child.on('close', (exitCode) => {
          clearTimeout(timer);
          out.off('close', stop);
          resolve({ exitCode, cut, stderr });
        });
      });
    } finally {
      await files.cleanup();
    }
  }
}
