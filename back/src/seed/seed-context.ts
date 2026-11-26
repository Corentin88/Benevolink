/**
 * Seed de recette : contexte partagé (services Nest, PRNG à graine fixe, dates relatives,
 * journal des scénarios et des écarts). Aucune donnée réelle, aucun appel réseau.
 */
import type { INestApplicationContext, Type } from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import type { Prisma } from 'prisma/generated/prisma/client';
import type { AuthUser } from 'src/auth/access/resource-access.service';
import { localDayStart } from 'src/discovery/discovery-rules';

export const SEED_DOMAIN = 'recette.benevolink.test';
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** PRNG déterministe (mulberry32) : mêmes données à chaque exécution, seules les dates bougent. */
export class Rng {
  private state: number;
  constructor(seed: number) {
    this.state = seed >>> 0;
  }
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }
  pick<T>(list: readonly T[]): T {
    return list[Math.floor(this.next() * list.length)];
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
  shuffle<T>(list: readonly T[]): T[] {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }
  sample<T>(list: readonly T[], n: number): T[] {
    return this.shuffle(list).slice(0, Math.min(n, list.length));
  }
}

/** Compte de démonstration créé par la seed. */
export interface SeedUser {
  id: number;
  key: string;
  mail: string;
  firstName: string;
  lastName: string;
  verified: boolean;
  /** Rôles / activités (rapport) */
  roles: string[];
  /** Scénario à tester avec ce compte (rapport) */
  scenario: string;
}

export interface SeedOrg {
  id: number;
  key: string;
  name: string;
  city: string;
  ownerId: number;
  managerIds: number[];
  state: string;
}

export interface SeedSlot {
  id: number;
  taskId: number;
  start: Date;
  end: Date;
  capacity: number;
}

export interface SeedEvent {
  id: number;
  key: string;
  name: string;
  orgId: number;
  principalId: number;
  kind: EventKind;
  start: Date;
  end: Date;
  slots: SeedSlot[];
  roomId: number;
}

export type EventKind =
  | 'past'
  | 'today'
  | 'upcoming'
  | 'urgent'
  | 'full'
  | 'far'
  | 'draft'
  | 'cancelled';

/** Écart ou action refusée : jamais masquée, reportée dans le bilan. */
export interface SeedWarning {
  step: string;
  message: string;
}

export class SeedContext {
  readonly rng = new Rng(20261125);
  readonly now = new Date();
  readonly users = new Map<string, SeedUser>();
  readonly orgs = new Map<string, SeedOrg>();
  readonly events: SeedEvent[] = [];
  readonly warnings: SeedWarning[] = [];
  /** Scénarios clés : titre → lignes (rapport) */
  readonly scenarios = new Map<string, string[]>();
  /** Intervalles confirmés par bénévole (évite tout chevauchement involontaire) */
  private readonly busy = new Map<number, { start: number; end: number }[]>();
  /** Échéance de la seed (SEED_TIMEOUT_MINUTES) : au-delà, arrêt propre à la prochaine action */
  deadline = Number.POSITIVE_INFINITY;
  /** Même refus répété (message normalisé) : au-delà de ce seuil, arrêt (pas de boucle d'échecs) */
  static readonly MAX_SAME_WARNING = 25;
  private readonly warningCounts = new Map<string, number>();

  /** Client des écritures directes : la base, ou la transaction d'un lot (`batch`). */
  db: Prisma.TransactionClient;

  constructor(
    readonly app: INestApplicationContext,
    readonly prisma: PrismaService,
    readonly storageDir: string,
  ) {
    this.db = prisma;
  }

  /**
   * Lot d'écritures directes dans UNE transaction (une validation au lieu de centaines : la
   * durée est dominée par les validations). Jamais d'appel de service à l'intérieur.
   */
  async batch<T>(fn: () => Promise<T>): Promise<T> {
    if (this.db !== this.prisma) return fn();
    return this.prisma.$transaction(
      async (tx) => {
        this.db = tx;
        try {
          return await fn();
        } finally {
          this.db = this.prisma;
        }
      },
      { timeout: 300_000, maxWait: 20_000 },
    );
  }

  get<T>(type: Type<T>): T {
    return this.app.get(type, { strict: false });
  }

  /** Instant UTC : jour local Europe/Paris décalé de `days`, à hh:mm locales. */
  at(days: number, hour: number, minute = 0): Date {
    return new Date(
      localDayStart(this.now, days).getTime() + hour * HOUR + minute * MINUTE,
    );
  }

  /** Instant relatif à l'exécution, arrondi au quart d'heure. */
  fromNow(ms: number): Date {
    const t = this.now.getTime() + ms;
    return new Date(Math.round(t / (15 * MINUTE)) * 15 * MINUTE);
  }

  hours(n: number) {
    return n * HOUR;
  }
  days(n: number) {
    return n * DAY;
  }

  user(key: string): SeedUser {
    const u = this.users.get(key);
    if (!u) throw new Error(`Compte de seed inconnu : ${key}`);
    return u;
  }

  org(key: string): SeedOrg {
    const o = this.orgs.get(key);
    if (!o) throw new Error(`Association de seed inconnue : ${key}`);
    return o;
  }

  event(key: string): SeedEvent {
    const e = this.events.find((x) => x.key === key);
    if (!e) throw new Error(`Événement de seed inconnu : ${key}`);
    return e;
  }

  /** Utilisateur authentifié tel que le placerait l'AuthGuard. */
  auth(userId: number): AuthUser {
    const u = [...this.users.values()].find((x) => x.id === userId);
    return {
      userId,
      role: 'volunteer',
      emailVerified: u ? u.verified : true,
    };
  }

  /** Le bénévole est-il libre sur [start, end[ (missions confirmées) ? */
  isFree(userId: number, start: Date, end: Date) {
    return !(this.busy.get(userId) ?? []).some(
      (b) => b.start < end.getTime() && start.getTime() < b.end,
    );
  }

  markBusy(userId: number, start: Date, end: Date) {
    const list = this.busy.get(userId) ?? [];
    list.push({ start: start.getTime(), end: end.getTime() });
    this.busy.set(userId, list);
  }

  release(userId: number, start: Date) {
    const list = this.busy.get(userId) ?? [];
    this.busy.set(
      userId,
      list.filter((b) => b.start !== start.getTime()),
    );
  }

  note(scenario: string, line: string) {
    const lines = this.scenarios.get(scenario) ?? [];
    lines.push(line);
    this.scenarios.set(scenario, lines);
  }

  /** Arrêt propre si l'échéance est dépassée (vérifié avant chaque action et chaque étape). */
  checkDeadline() {
    if (Date.now() > this.deadline)
      throw new Error(
        'Délai maximal de la seed dépassé (SEED_TIMEOUT_MINUTES) : arrêt propre, base de test à recréer.',
      );
  }

  /** Refus journalisé immédiatement ; un même refus répété en série arrête la seed. */
  warn(step: string, message: string) {
    this.warnings.push({ step, message });
    console.warn(`  ! ${step} : ${message}`);
    const key = message.replace(/\d+/g, '#');
    const n = (this.warningCounts.get(key) ?? 0) + 1;
    this.warningCounts.set(key, n);
    if (n > SeedContext.MAX_SAME_WARNING)
      throw new Error(
        `Refus répété ${n} fois (« ${key} ») : arrêt de la seed, aucune nouvelle tentative.`,
      );
  }

  /** Action métier via un service : un refus inattendu est reporté, jamais contourné. */
  async attempt<T>(step: string, fn: () => Promise<T>): Promise<T | null> {
    this.checkDeadline();
    try {
      return await fn();
    } catch (error) {
      const e = error as { message?: string; response?: { code?: string } };
      const code = e.response?.code ? ` [${e.response.code}]` : '';
      this.warn(step, `${e.message ?? String(error)}${code}`);
      return null;
    }
  }
}

export function displayName(u: SeedUser) {
  return `${u.firstName} ${u.lastName}`;
}
