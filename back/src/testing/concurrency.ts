/**
 * Synchronisation EXPLICITE des tests de concurrence (C2) : aucun délai arbitraire.
 *
 * - `holdTransaction` ouvre une transaction concurrente, y exécute `body` (verrous, écritures
 *   non validées), puis la garde ouverte jusqu'à `commit()`.
 * - `pauseAt` intercepte le prochain appel d'une méthode d'un service : la promesse renvoyée
 *   est résolue au moment où le service y arrive (après ses lectures préalables), puis la
 *   méthode d'origine s'exécute normalement.
 *
 * Fichier de test uniquement (aucun import applicatif).
 */
import type { Prisma } from 'prisma/generated/prisma/client';

export interface Gate {
  promise: Promise<void>;
  open: () => void;
}

export function gate(): Gate {
  let open!: () => void;
  const promise = new Promise<void>((resolve) => (open = resolve));
  return { promise, open };
}

interface TransactionRunner {
  $transaction<T>(
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
    options?: { isolationLevel?: 'ReadCommitted'; timeout?: number },
  ): Promise<T>;
}

export interface HeldTransaction {
  /** Valide la transaction et attend sa fin (erreur éventuelle propagée). */
  commit: () => Promise<void>;
}

export async function holdTransaction(
  prisma: TransactionRunner,
  body: (tx: Prisma.TransactionClient) => Promise<unknown>,
): Promise<HeldTransaction> {
  const ready = gate();
  const release = gate();
  const done = prisma.$transaction(
    async (tx) => {
      await body(tx);
      ready.open();
      await release.promise;
    },
    { isolationLevel: 'ReadCommitted', timeout: 30_000 },
  );
  // `body` en échec : l'erreur remonte au lieu de bloquer le test
  await Promise.race([ready.promise, done]);
  return {
    commit: async () => {
      release.open();
      await done;
    },
  };
}

interface RawRunner {
  $queryRaw<T = unknown>(
    query: TemplateStringsArray,
    ...values: unknown[]
  ): Promise<T>;
}

/**
 * Attend qu'une AUTRE connexion exécute une requête dont le texte contient `fragment` (requête
 * en cours = bloquée sur un verrou tenu par une transaction gardée ouverte). Condition vérifiée
 * dans `information_schema.PROCESSLIST` (connexions du même compte, sans privilège PROCESS) ;
 * échec explicite au-delà de `timeoutMs`.
 */
export async function waitForBlockedQuery(
  prisma: RawRunner,
  fragment: string,
  timeoutMs = 10_000,
): Promise<void> {
  const pattern = `%${fragment}%`;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const rows = await prisma.$queryRaw<{ n: bigint | number }[]>`
      SELECT COUNT(*) AS n FROM information_schema.PROCESSLIST
      WHERE ID <> CONNECTION_ID() AND COMMAND IN ('Query', 'Execute') AND INFO LIKE ${pattern}`;
    if (Number(rows[0]?.n ?? 0) > 0) return;
    if (Date.now() > deadline) {
      const seen = await prisma.$queryRaw<
        { COMMAND: string; STATE: string | null; INFO: string | null }[]
      >`SELECT COMMAND, STATE, INFO FROM information_schema.PROCESSLIST
        WHERE ID <> CONNECTION_ID()`;
      throw new Error(
        `Aucune requête bloquée « ${fragment} » observée ; connexions : ${JSON.stringify(seen)}`,
      );
    }
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

export interface Blocked {
  /** Résolue quand le prochain appel arrive (il est alors suspendu). */
  reached: Promise<void>;
  /** Laisse l'appel suspendu s'exécuter. */
  release: () => void;
}

/**
 * Suspend le PROCHAIN appel de `target[method]` jusqu'à `release()` (les appels suivants ne
 * sont pas interceptés) : met une opération en pause à un point précis pendant qu'une autre
 * s'exécute entièrement.
 */
export function blockAt<T extends object>(
  target: T,
  method: keyof T & string,
): Blocked {
  const reached = gate();
  const released = gate();
  const record = target as Record<string, unknown>;
  const original = record[method] as (...args: unknown[]) => unknown;
  const hadOwn = Object.hasOwn(target, method);
  record[method] = async function (this: unknown, ...args: unknown[]) {
    if (hadOwn) record[method] = original;
    else delete record[method];
    reached.open();
    await released.promise;
    return (await original.apply(this, args)) as unknown;
  };
  return { reached: reached.promise, release: released.open };
}

/** Résolue quand le PROCHAIN appel de `target[method]` commence ; l'appel continue ensuite. */
export function pauseAt<T extends object>(
  target: T,
  method: keyof T & string,
): Promise<void> {
  const reached = gate();
  const record = target as Record<string, unknown>;
  const original = record[method] as (...args: unknown[]) => unknown;
  const hadOwn = Object.hasOwn(target, method);
  record[method] = function (this: unknown, ...args: unknown[]) {
    if (hadOwn) record[method] = original;
    else delete record[method];
    reached.open();
    return original.apply(this, args) as unknown;
  };
  return reached.promise;
}
