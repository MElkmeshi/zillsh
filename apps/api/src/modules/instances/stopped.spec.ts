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
    expect(statusAfter('stop', ok)).toBe('stopped');
    expect(statusAfter('stop', failed)).toBeNull();
    expect(statusAfter('stop', unreachable)).toBeNull();
  });

  it('runs after any start the server heard, failed included', () => {
    expect(statusAfter('start', ok)).toBe('running');
    // instance_start served Odoo and enabled the unit before it waited.
    expect(statusAfter('start', failed)).toBe('running');
    expect(statusAfter('start', unreachable)).toBeNull();
  });
});
