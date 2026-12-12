import {
  databaseSizeCommand,
  filestoreSizeCommand,
  KEEP_DAYS,
  noFilestore,
  oldestKeptDay,
  parseBytes,
  utcDay,
} from './sizes.js';

describe('size readings', () => {
  it('are kept 90 days, today included', () => {
    expect(KEEP_DAYS).toBe(90);
    const now = new Date('2026-12-13T10:00:00Z');
    expect(utcDay(now)).toBe('2026-12-13');
    // 2026-09-15 to 2026-12-13 is 90 days.
    expect(oldestKeptDay(now)).toBe('2026-09-15');
    // Late in the UTC day, still that day.
    expect(oldestKeptDay(new Date('2026-12-13T23:59:59Z'))).toBe('2026-09-15');
    expect(oldestKeptDay(new Date('2026-12-14T00:00:00Z'))).toBe('2026-09-16');
  });

  it('read the database as its own role, and the filestore at idle priority', () => {
    expect(databaseSizeCommand('k3x9m2pa')).toEqual([
      'sudo',
      '-n',
      '-u',
      'zill_k3x9m2pa',
      'psql',
      '-X',
      '-q',
      '-t',
      '-A',
      '-d',
      'zill_k3x9m2pa',
      '-c',
      'SELECT pg_database_size(current_database())',
    ]);
    expect(filestoreSizeCommand('k3x9m2pa')).toEqual([
      'sudo',
      '-n',
      '-u',
      'zill_k3x9m2pa',
      'ionice',
      '-c',
      '3',
      'nice',
      '-n',
      '19',
      'du',
      '-sb',
      '/opt/zill/instances/k3x9m2pa/data/filestore/zill_k3x9m2pa',
    ]);
  });

  it('take only an instance id', () => {
    expect(() => databaseSizeCommand('x; rm -rf /')).toThrow();
    expect(() => filestoreSizeCommand('../etc00')).toThrow();
  });

  it("parse psql's number and du's first field", () => {
    expect(parseBytes('7894563\n')).toBe(7894563);
    expect(
      parseBytes(
        '5120731\t/opt/zill/instances/k3x9m2pa/data/filestore/zill_k3x9m2pa\n',
      ),
    ).toBe(5120731);
    expect(parseBytes('')).toBeNull();
    expect(parseBytes('ERROR: permission denied')).toBeNull();
    expect(parseBytes('99999999999999999999\n')).toBeNull();
    expect(
      noFilestore(
        "du: cannot access '/opt/zill/instances/k3x9m2pa/data/filestore/zill_k3x9m2pa': No such file or directory",
      ),
    ).toBe(true);
    expect(noFilestore('du: Permission denied')).toBe(false);
  });
});
