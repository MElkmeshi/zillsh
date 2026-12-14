import { ConflictException } from '@nestjs/common';
import {
  becomesDefault,
  defaultRefusal,
  type RemovalFacts,
  removalRefusal,
} from './storage-rules.js';

const storage = { name: 'Box', isDefault: false, status: 'ready' as const };
const free: RemovalFacts = { pickedBy: [], others: 1, backups: 0, busy: false };
const codeOf = (error: unknown) =>
  (error as ConflictException).getResponse() as Record<string, unknown>;

describe('the default', () => {
  it("is the team's first storage, and a later one only when asked", () => {
    expect(becomesDefault(undefined, 0)).toBe(true);
    expect(becomesDefault(false, 0)).toBe(true);
    expect(becomesDefault(undefined, 2)).toBe(false);
    expect(becomesDefault(false, 2)).toBe(false);
    expect(becomesDefault(true, 2)).toBe(true);
  });

  it('is never unset, only moved: isDefault false on it is a 409', () => {
    const refusal = defaultRefusal({ isDefault: true }, false);
    expect(refusal).toBeInstanceOf(ConflictException);
    expect(codeOf(refusal)).toMatchObject({ code: 'default' });
    expect(defaultRefusal({ isDefault: true }, true)).toBeNull();
    expect(defaultRefusal({ isDefault: true }, undefined)).toBeNull();
    expect(defaultRefusal({ isDefault: false }, false)).toBeNull();
    expect(defaultRefusal({ isDefault: false }, true)).toBeNull();
  });
});

describe('removing a storage', () => {
  it('is refused while instances pick it, with their list', () => {
    const pickedBy = [
      { id: 'abcdefgh', name: 'shop' },
      { id: 'ijklmnop', name: 'crm' },
    ];
    const refusal = removalRefusal(storage, { ...free, pickedBy }, true);
    expect(codeOf(refusal)).toEqual({
      statusCode: 409,
      error: 'Conflict',
      code: 'picked',
      message: 'shop, crm pick Box: give them another storage first',
      instances: pickedBy,
    });
  });

  it('is refused for the default while other storages exist, and allowed for the last one', () => {
    const theDefault = { ...storage, isDefault: true };
    expect(codeOf(removalRefusal(theDefault, free, true))).toMatchObject({
      code: 'default',
    });
    expect(
      removalRefusal(theDefault, { ...free, others: 0 }, false),
    ).toBeNull();
  });

  it('is refused while it holds backups, unless they go with it', () => {
    const holding = { ...free, backups: 3 };
    expect(codeOf(removalRefusal(storage, holding, false))).toMatchObject({
      code: 'has_backups',
      backups: 3,
      message:
        'Box holds 3 backups: remove it with deleteBackups to delete them too',
    });
    expect(removalRefusal(storage, holding, true)).toBeNull();
    expect(removalRefusal(storage, free, false)).toBeNull();
  });

  it('is refused while a backup to it or its own run is on its way, or it is being removed', () => {
    expect(
      codeOf(removalRefusal(storage, { ...free, busy: true }, true)),
    ).toMatchObject({
      code: 'busy',
    });
    expect(
      codeOf(removalRefusal({ ...storage, status: 'removing' }, free, true)),
    ).toMatchObject({ code: 'busy', message: 'Box is being removed already' });
  });

  it('names the first reason: busy, then picked, then default, then backups', () => {
    const everything: RemovalFacts = {
      pickedBy: [{ id: 'abcdefgh', name: 'shop' }],
      others: 1,
      backups: 2,
      busy: true,
    };
    const theDefault = { ...storage, isDefault: true };
    const code = (facts: RemovalFacts) =>
      codeOf(removalRefusal(theDefault, facts, false)).code;
    expect(code(everything)).toBe('busy');
    expect(code({ ...everything, busy: false })).toBe('picked');
    expect(code({ ...everything, busy: false, pickedBy: [] })).toBe('default');
    expect(code({ ...everything, busy: false, pickedBy: [], others: 0 })).toBe(
      'has_backups',
    );
  });
});
