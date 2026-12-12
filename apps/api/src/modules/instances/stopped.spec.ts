import { ConflictException } from '@nestjs/common';
import { INSTANCE_STATUSES } from './entities.js';
import { refuseWhileStopped, START_FIRST, statusAfter } from './stopped.js';

describe('a stopped instance', () => {
  it('refuses with 409 stopped, "Start the instance first"', () => {
    let error: unknown;
    try {
      refuseWhileStopped({ status: 'stopped' });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).getResponse()).toEqual(
      expect.objectContaining({
        statusCode: 409,
        code: 'stopped',
        message: START_FIRST,
      }),
    );
    expect(START_FIRST).toBe('Start the instance first');
  });

  it('lets every other status through', () => {
    for (const status of INSTANCE_STATUSES.filter((s) => s !== 'stopped'))
      expect(() => refuseWhileStopped({ status })).not.toThrow();
  });
});

describe('statusAfter', () => {
  const ok = { ok: true, unreachable: false };
  const failed = { ok: false, unreachable: false };
  const unreachable = { ok: false, unreachable: true };

  it('stops only on a successful stop', () => {
    expect(statusAfter('stop', ok, 'running')).toBe('stopped');
    expect(statusAfter('stop', failed, 'running')).toBeNull();
    expect(statusAfter('stop', unreachable, 'running')).toBeNull();
  });

  it('runs after any start of a stopped instance the server heard, failed included', () => {
    expect(statusAfter('start', ok, 'stopped')).toBe('running');
    // instance_start served Odoo and enabled the unit before it waited.
    expect(statusAfter('start', failed, 'stopped')).toBe('running');
    expect(statusAfter('start', unreachable, 'stopped')).toBeNull();
  });

  it('leaves an instance that was not stopped as it was after a failed start', () => {
    expect(statusAfter('start', ok, 'failed')).toBe('running');
    expect(statusAfter('start', failed, 'failed')).toBeNull();
    expect(statusAfter('start', failed, 'running')).toBeNull();
  });
});
