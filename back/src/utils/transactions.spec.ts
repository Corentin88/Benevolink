import { BACKGROUND_TX, TX_DEFAULTS } from 'prisma/transaction-defaults';
import { readCommitted } from './transactions';

describe('options transactionnelles (C2)', () => {
  const fakePrisma = () => {
    const $transaction = jest.fn(
      (fn: (tx: unknown) => Promise<unknown>, _options?: unknown) => fn({}),
    );
    return { prisma: { $transaction } as never, $transaction };
  };

  it('valeurs par défaut : READ COMMITTED, maxWait 5 s, timeout 15 s', () => {
    expect(TX_DEFAULTS).toEqual({
      isolationLevel: 'ReadCommitted',
      maxWait: 5_000,
      timeout: 15_000,
    });
    expect(BACKGROUND_TX).toEqual({ maxWait: 10_000, timeout: 30_000 });
  });

  it('readCommitted sans option applique les valeurs par défaut', async () => {
    const { prisma, $transaction } = fakePrisma();
    await expect(
      readCommitted(prisma, () => Promise.resolve(42)),
    ).resolves.toBe(42);
    expect($transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: 'ReadCommitted',
      maxWait: 5_000,
      timeout: 15_000,
    });
  });

  it('readCommitted transmet les délais d’arrière-plan sans changer l’isolation', async () => {
    const { prisma, $transaction } = fakePrisma();
    await readCommitted(prisma, () => Promise.resolve(null), BACKGROUND_TX);
    expect($transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: 'ReadCommitted',
      maxWait: 10_000,
      timeout: 30_000,
    });
  });

  it('un délai partiel complète les autres valeurs par défaut', async () => {
    const { prisma, $transaction } = fakePrisma();
    await readCommitted(prisma, () => Promise.resolve(null), {
      timeout: 20_000,
    });
    expect($transaction.mock.calls[0][1]).toEqual({
      isolationLevel: 'ReadCommitted',
      maxWait: 5_000,
      timeout: 20_000,
    });
  });
});
