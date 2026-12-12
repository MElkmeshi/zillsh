import { BadRequestException, ConflictException } from '@nestjs/common';
import { removalChoices, removalJob, removalRefusal } from './removal.js';

const none = removalChoices({});
const can = { hasStorage: true, hasDatabase: true };

describe('removal choices', () => {
  it('are all off unless sent as true', () => {
    expect(none).toEqual({
      keepDatabase: false,
      keepFilestore: false,
      finalBackup: false,
      deleteBackups: false,
    });
    expect(removalChoices({ keepDatabase: true, finalBackup: false })).toEqual({
      ...none,
      keepDatabase: true,
    });
  });

  it('refuse a final backup with deleteBackups, without storage, or without a database', () => {
    const final = { ...none, finalBackup: true };
    expect(removalRefusal(final, can)).toBeNull();
    expect(
      removalRefusal({ ...final, deleteBackups: true }, can),
    ).toBeInstanceOf(BadRequestException);
    expect(
      removalRefusal(final, { hasStorage: false, hasDatabase: true }),
    ).toBeInstanceOf(BadRequestException);
    const noDatabase = removalRefusal(final, {
      hasStorage: true,
      hasDatabase: false,
    });
    expect(noDatabase).toBeInstanceOf(ConflictException);
    expect(noDatabase?.getResponse()).toEqual(
      expect.objectContaining({ code: 'no_database' }),
    );
  });

  it('need nothing without a final backup', () => {
    const all = {
      keepDatabase: true,
      keepFilestore: true,
      finalBackup: false,
      deleteBackups: true,
    };
    expect(
      removalRefusal(all, { hasStorage: false, hasDatabase: false }),
    ).toBeNull();
  });

  it('leave the job as it always was when all are off', () => {
    expect(
      removalJob({ id: 'shop0001', status: 'running' }, 'run-1', none, null),
    ).toEqual({ instanceId: 'shop0001', runId: 'run-1' });
  });

  it('carry what is on, and where a failed final backup leaves the instance', () => {
    expect(
      removalJob(
        { id: 'shop0001', status: 'stopped' },
        'run-1',
        { ...none, keepDatabase: true, keepFilestore: true, finalBackup: true },
        'backup-1',
      ),
    ).toEqual({
      instanceId: 'shop0001',
      runId: 'run-1',
      keepDatabase: true,
      keepFilestore: true,
      finalBackupId: 'backup-1',
      statusBefore: 'stopped',
    });
    expect(
      removalJob(
        { id: 'shop0001', status: 'updating' },
        'run-1',
        { ...none, finalBackup: true },
        'backup-1',
      ).statusBefore,
    ).toBe('running');
    expect(
      removalJob(
        { id: 'shop0001', status: 'failed' },
        'run-1',
        { ...none, deleteBackups: true },
        null,
      ),
    ).toEqual({ instanceId: 'shop0001', runId: 'run-1', deleteBackups: true });
  });
});
