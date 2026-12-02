import { randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import {
  BadRequestException,
  CallHandler,
  ExecutionContext,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { lastValueFrom, of, throwError } from 'rxjs';
import { Prisma } from 'prisma/generated/prisma/client';
import {
  LoggingInterceptor,
  SLOW_REQUEST_MS,
  errorKind,
  formatEntry,
} from './logging.interceptor';

/**
 * Valeurs sensibles FICTIVES, générées en mémoire à chaque exécution (aucun secret dans le
 * dépôt) : jeton au format JWT (trois segments base64url, jamais signé ni vérifié), cookie de
 * session, mot de passe et jeton de chaîne de requête.
 */
const fakeSecret = (bytes = 24) => randomBytes(bytes).toString('base64url');
const SENSITIVE = {
  jwt: [fakeSecret(12), fakeSecret(24), fakeSecret(32)].join('.'),
  refreshCookie: fakeSecret(),
  password: fakeSecret(16),
  queryToken: fakeSecret(12),
};

/** Requête et réponse Express simulées : la réponse émet `finish` quand le test l'envoie. */
function http(
  over: { url?: string; routePath?: string; correlationId?: string } = {},
) {
  const request = {
    method: 'GET',
    url: over.url ?? '/discovery/search?lat=48.856613&lng=2.352222',
    route: { path: over.routePath ?? '/discovery/search' },
    headers: {
      authorization: `Bearer ${SENSITIVE.jwt}`,
      cookie: `refresh_token=${SENSITIVE.refreshCookie}`,
    },
    body: { password: SENSITIVE.password, mail: 'personne@example.org' },
    user: { userId: 42, role: 'volunteer' },
    correlationId: over.correlationId,
  };
  const response = Object.assign(new EventEmitter(), { statusCode: 200 });
  const context = {
    getType: () => 'http',
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
  } as unknown as ExecutionContext;
  /** Simule l'envoi de la réponse (statut final, après les filtres d'exception). */
  const finish = (status: number) => {
    response.statusCode = status;
    response.emit('finish');
  };
  return { request, response, context, finish };
}

const handler = (result: () => unknown): CallHandler => ({
  handle: () =>
    (() => {
      try {
        return of(result());
      } catch (e) {
        return throwError(() => e);
      }
    })(),
});
const failing = (error: unknown): CallHandler => ({
  handle: () => throwError(() => error),
});

describe('LoggingInterceptor (journalisation technique locale)', () => {
  let warn: jest.SpyInstance;
  let error: jest.SpyInstance;
  let clock: number;
  const interceptor = new LoggingInterceptor();
  const logged = () =>
    [...warn.mock.calls, ...error.mock.calls].map((c) => String(c[0]));

  beforeEach(() => {
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    error = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    clock = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => clock);
  });
  afterEach(() => jest.restoreAllMocks());

  it('requête réussie ordinaire : aucun journal, réponse inchangée', async () => {
    const { context, finish } = http();
    const body = { items: [1, 2] };
    await expect(
      lastValueFrom(
        interceptor.intercept(
          context,
          handler(() => body),
        ),
      ),
    ).resolves.toBe(body);
    clock += 120;
    finish(200);
    expect(logged()).toEqual([]);
  });

  it(`requête lente (≥ ${SLOW_REQUEST_MS} ms) : avertissement avec statut réel et modèle de route`, async () => {
    const { context, finish, request } = http();
    await lastValueFrom(
      interceptor.intercept(
        context,
        handler(() => ({})),
      ),
    );
    clock += SLOW_REQUEST_MS + 345;
    finish(201);
    expect(error).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toBe(
      `Requête lente : GET /discovery/search status=201 durationMs=${SLOW_REQUEST_MS + 345} correlationId=${request.correlationId}`,
    );
  });

  it('juste sous le seuil : non journalisée', async () => {
    const { context, finish } = http();
    await lastValueFrom(
      interceptor.intercept(
        context,
        handler(() => ({})),
      ),
    );
    clock += SLOW_REQUEST_MS - 1;
    finish(200);
    expect(logged()).toEqual([]);
  });

  it('erreur 4xx ordinaire : relancée telle quelle, non journalisée', async () => {
    const { context, finish } = http();
    const thrown = new BadRequestException('Données invalides');
    await expect(
      lastValueFrom(interceptor.intercept(context, failing(thrown))),
    ).rejects.toBe(thrown);
    finish(400);
    expect(logged()).toEqual([]);
  });

  it('erreur inattendue (500) : journalisée par sa classe seule, erreur propagée sans modification', async () => {
    const { context, finish, request } = http();
    const thrown = new TypeError(
      'Cannot read properties of personne@example.org secret=abc',
    );
    await expect(
      lastValueFrom(interceptor.intercept(context, failing(thrown))),
    ).rejects.toBe(thrown);
    expect(thrown.message).toContain('personne@example.org');
    clock += 30;
    finish(500);
    expect(error).toHaveBeenCalledTimes(1);
    expect(String(error.mock.calls[0][0])).toBe(
      `Erreur serveur : GET /discovery/search status=500 durationMs=30 correlationId=${request.correlationId} error=TypeError`,
    );
    // Un seul argument : aucune pile d'appels transmise au Logger
    expect(error.mock.calls[0]).toHaveLength(1);
  });

  it('503 (expiration transactionnelle convertie par le filtre C2) : journalisée avec le statut réel', async () => {
    const { context, finish } = http({ routePath: '/event/:id/cancel' });
    const timeout = new Prisma.PrismaClientKnownRequestError('expired', {
      code: 'P2028',
      clientVersion: 'test',
      meta: { timeout: 15000 },
    });
    await expect(
      lastValueFrom(interceptor.intercept(context, failing(timeout))),
    ).rejects.toBe(timeout);
    finish(503);
    expect(String(error.mock.calls[0][0])).toContain(
      'GET /event/:id/cancel status=503',
    );
    expect(String(error.mock.calls[0][0])).toContain(
      'error=PrismaClientKnownRequestError P2028',
    );
  });

  it('409 (conflit transactionnel converti par le filtre C2) : non journalisé', async () => {
    const { context, finish } = http();
    const conflict = new Prisma.PrismaClientKnownRequestError('deadlock', {
      code: 'P2034',
      clientVersion: 'test',
    });
    await expect(
      lastValueFrom(interceptor.intercept(context, failing(conflict))),
    ).rejects.toBe(conflict);
    finish(409);
    expect(logged()).toEqual([]);
  });

  it('exception HTTP 5xx volontaire : journalisée sans son message', async () => {
    const { context, finish } = http();
    await expect(
      lastValueFrom(
        interceptor.intercept(
          context,
          failing(new ServiceUnavailableException('détail interne secret')),
        ),
      ),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    finish(503);
    expect(String(error.mock.calls[0][0])).toContain(
      'error=ServiceUnavailableException',
    );
    expect(logged().join('\n')).not.toContain('détail interne secret');
  });

  it('aucune donnée sensible : ni URL réelle, chaîne de requête, GPS, corps, jeton, cookie ni compte', async () => {
    const { context, finish } = http({
      url: `/event/12?token=${SENSITIVE.queryToken}&lat=48.856613`,
      routePath: '/event/:id',
    });
    await expect(
      lastValueFrom(
        interceptor.intercept(context, failing(new Error('boom personne'))),
      ),
    ).rejects.toThrow('boom personne');
    clock += SLOW_REQUEST_MS * 2;
    finish(500);
    const text = logged().join('\n');
    expect(text).toContain('GET /event/:id status=500');
    for (const secret of [
      '?',
      'token=',
      SENSITIVE.queryToken,
      '48.856613',
      '/event/12',
      SENSITIVE.password,
      'personne@example.org',
      SENSITIVE.jwt,
      ...SENSITIVE.jwt.split('.'),
      'Bearer',
      'refresh_token',
      SENSITIVE.refreshCookie,
      'boom personne',
      'userId',
      'stack',
    ])
      expect(text).not.toContain(secret);
  });

  it("identifiant de corrélation : conservé s'il existe, créé sinon, présent dans le journal", async () => {
    const existing = http({ correlationId: 'corr-from-upstream' });
    await lastValueFrom(
      interceptor.intercept(
        existing.context,
        handler(() => ({})),
      ),
    );
    expect(existing.request.correlationId).toBe('corr-from-upstream');
    clock += SLOW_REQUEST_MS;
    existing.finish(200);
    expect(String(warn.mock.calls[0][0])).toContain(
      'correlationId=corr-from-upstream',
    );

    const fresh = http();
    await lastValueFrom(
      interceptor.intercept(
        fresh.context,
        handler(() => ({})),
      ),
    );
    expect(fresh.request.correlationId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
  });

  it('route non résolue : libellé neutre, jamais l’URL', () => {
    expect(
      formatEntry({
        method: 'POST',
        route: '(non routée)',
        status: 500,
        durationMs: 1,
        correlationId: 'c',
        error: 'Error',
      }),
    ).toBe(
      'POST (non routée) status=500 durationMs=1 correlationId=c error=Error',
    );
  });

  it('contexte non HTTP (WebSocket) : traversé sans journalisation ni modification', async () => {
    const context = {
      getType: () => 'ws',
    } as unknown as ExecutionContext;
    await expect(
      lastValueFrom(
        interceptor.intercept(
          context,
          handler(() => 'ack'),
        ),
      ),
    ).resolves.toBe('ack');
    expect(logged()).toEqual([]);
  });

  it('nature d’erreur : classe, code Prisma, jamais le message', () => {
    expect(errorKind(new RangeError('secret'))).toBe('RangeError');
    expect(
      errorKind(
        new Prisma.PrismaClientKnownRequestError('Unique constraint secret', {
          code: 'P2002',
          clientVersion: 'test',
        }),
      ),
    ).toBe('PrismaClientKnownRequestError P2002');
    expect(errorKind('texte brut secret')).toBe('string');
  });
});
