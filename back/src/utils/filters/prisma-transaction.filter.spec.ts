import { ArgumentsHost, Logger } from '@nestjs/common';
import { Prisma } from 'prisma/generated/prisma/client';
import {
  classifyTransactionError,
  PrismaTransactionFilter,
} from './prisma-transaction.filter';

const known = (code: string, meta?: Record<string, unknown>, message = 'x') =>
  new Prisma.PrismaClientKnownRequestError(message, {
    code,
    clientVersion: 'test',
    meta,
  });

/** Erreur MariaDB telle que l'adaptateur la transmet (`meta.driverAdapterError.cause`). */
const driver = (prismaCode: string, mariadbCode: number) =>
  known(prismaCode, {
    driverAdapterError: {
      cause: {
        originalCode: String(mariadbCode),
        kind: 'mysql',
        code: mariadbCode,
      },
    },
  });

describe('classifyTransactionError', () => {
  it.each([
    ['P2034 (interblocage, requête de modèle)', known('P2034')],
    ['1213 sur requête brute (P2010)', driver('P2010', 1213)],
    ['1020 sur requête de modèle (P2039)', driver('P2039', 1020)],
    ['1020 sur requête brute (P2010)', driver('P2010', 1020)],
  ])('%s → conflit', (_label, error) => {
    expect(classifyTransactionError(error)).toBe('conflict');
  });

  it.each([
    [
      'P2028 expirée',
      known('P2028', { timeout: 15000, timeTaken: 15200 }, 'expired'),
    ],
    [
      'P2028 ouverture impossible',
      known(
        'P2028',
        undefined,
        'Transaction API error: Unable to start a transaction in the given time.',
      ),
    ],
    ['attente de verrou dépassée (1205)', driver('P2039', 1205)],
  ])('%s → délai', (_label, error) => {
    expect(classifyTransactionError(error)).toBe('timeout');
  });

  it.each([
    [
      'P2028 transaction déjà close (programmation)',
      known(
        'P2028',
        undefined,
        'Transaction API error: Transaction already closed: A query cannot be executed on a committed transaction.',
      ),
    ],
    ['P2028 transaction introuvable', known('P2028', undefined, 'not found')],
    ['unicité P2002', known('P2002')],
    ['autre erreur MariaDB (1054)', driver('P2039', 1054)],
    ['P2010 sans code d’origine', known('P2010')],
    ['erreur ordinaire', new Error('boom')],
  ])('%s → non convertie', (_label, error) => {
    expect(classifyTransactionError(error)).toBeNull();
  });
});

describe('PrismaTransactionFilter', () => {
  const setup = (type: 'http' | 'ws' = 'http') => {
    const reply = jest.fn();
    const adapter = {
      reply,
      isHeadersSent: () => false,
      end: jest.fn(),
    };
    const filter = new PrismaTransactionFilter(adapter as never);
    const host = {
      getType: () => type,
      getArgByIndex: () => ({}),
      getArgs: () => [{}, {}],
    } as unknown as ArgumentsHost;
    return { filter, host, reply };
  };

  beforeAll(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });
  afterAll(() => jest.restoreAllMocks());

  it('conflit → 409 CONCURRENT_UPDATE', () => {
    const { filter, host, reply } = setup();
    filter.catch(driver('P2039', 1020), host);
    expect(reply).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ statusCode: 409, code: 'CONCURRENT_UPDATE' }),
      409,
    );
  });

  it('expiration → 503 TRANSACTION_TIMEOUT', () => {
    const { filter, host, reply } = setup();
    filter.catch(known('P2028', { timeout: 15000, timeTaken: 16000 }), host);
    expect(reply).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ statusCode: 503, code: 'TRANSACTION_TIMEOUT' }),
      503,
    );
  });

  it('autre erreur Prisma → traitement par défaut (500), jamais masquée', () => {
    const { filter, host, reply } = setup();
    filter.catch(known('P2002'), host);
    expect(reply).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ statusCode: 500 }),
      500,
    );
  });
});
