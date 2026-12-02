import { createHash } from 'node:crypto';
import { createSessionMethods } from './session';

jest.mock('~/config/winston', () => ({
  error: jest.fn(),
  warn: jest.fn(),
  debug: jest.fn(),
}));

describe('upsertSession', () => {
  it('stores an externally issued refresh token as a revocable hash', async () => {
    const storedSession = { _id: 'session-id' };
    const createIndexes = jest.fn().mockResolvedValue(undefined);
    const exec = jest.fn().mockResolvedValue(storedSession);
    const findOneAndUpdate = jest.fn().mockReturnValue({ exec });
    const mongoose = {
      models: { Session: { modelName: 'Session', createIndexes, findOneAndUpdate } },
    } as unknown as typeof import('mongoose');
    const methods = createSessionMethods(mongoose);
    const expiration = new Date(Date.now() + 60_000);

    const result = await methods.upsertSession('user-id', 'external-refresh', {
      expiration,
      tenantId: 'tenant-a',
    });

    const refreshTokenHash = createHash('sha256').update('external-refresh').digest('hex');
    expect(createIndexes).toHaveBeenCalledTimes(1);
    expect(findOneAndUpdate).toHaveBeenCalledWith(
      { user: 'user-id', refreshTokenHash },
      {
        $set: {
          user: 'user-id',
          refreshTokenHash,
          expiration,
          tenantId: 'tenant-a',
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    expect(result).toBe(storedSession);
  });

  it('deduplicates legacy duplicate sessions and retries unique index creation on E11000', async () => {
    const duplicateIndexError = Object.assign(
      new Error('could not create unique index: sessions index: user_1_refreshTokenHash_1'),
      { code: 11000 },
    );
    const createIndexes = jest
      .fn()
      .mockRejectedValueOnce(duplicateIndexError)
      .mockResolvedValueOnce(undefined);
    const deleteMany = jest.fn().mockResolvedValue({ deletedCount: 1 });
    const aggregate = jest.fn().mockResolvedValue([
      {
        _id: { user: 'user-id', refreshTokenHash: 'dup-hash' },
        ids: ['keep-id', 'drop-id'],
        count: 2,
      },
    ]);
    const storedSession = { _id: 'session-id' };
    const exec = jest.fn().mockResolvedValue(storedSession);
    const findOneAndUpdate = jest.fn().mockReturnValue({ exec });
    const mongoose = {
      models: {
        Session: {
          modelName: 'Session',
          createIndexes,
          deleteMany,
          aggregate,
          findOneAndUpdate,
        },
      },
    } as unknown as typeof import('mongoose');

    const methods = createSessionMethods(mongoose);
    const result = await methods.upsertSession('user-id', 'external-refresh', {
      expiration: new Date(Date.now() + 60_000),
    });

    expect(createIndexes).toHaveBeenCalledTimes(2);
    expect(deleteMany).toHaveBeenCalledTimes(2);
    expect(deleteMany).toHaveBeenLastCalledWith({ _id: { $in: ['drop-id'] } });
    expect(result).toBe(storedSession);
  });

  it('still propagates non-duplicate index build failures', async () => {
    const createIndexes = jest.fn().mockRejectedValue(new Error('Topology is closed'));
    const mongoose = {
      models: {
        Session: {
          modelName: 'Session',
          createIndexes,
          findOneAndUpdate: jest.fn(),
        },
      },
    } as unknown as typeof import('mongoose');

    const methods = createSessionMethods(mongoose);
    await expect(
      methods.upsertSession('user-id', 'external-refresh', {
        expiration: new Date(Date.now() + 60_000),
      }),
    ).rejects.toMatchObject({ code: 'UPSERT_SESSION_FAILED' });
  });
});
