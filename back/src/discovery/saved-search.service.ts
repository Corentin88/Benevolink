import { asText } from './discovery-rules';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import { saved_search_alert } from 'prisma/generated/prisma/enums';
import { notify } from 'src/notification/notify';
import { CandidateLoader } from './candidate-loader.service';
import { evaluate, resultKey, type Candidate } from './discovery-engine';
import { PersonalProfileService } from './personal-profile.service';
import { parseCriteria, storableCriteria } from './search-criteria';
import { VocabularyService } from './vocabulary.service';

export const MAX_SAVED_SEARCHES = 20;
/** Délai minimal entre deux alertes selon la fréquence. */
export const ALERT_PERIOD_MS: Record<saved_search_alert, number> = {
  off: Number.POSITIVE_INFINITY,
  immediate: 0,
  daily: 24 * 3_600_000,
  weekly: 7 * 24 * 3_600_000,
};
/** Réévaluation de la compatibilité : toutes les 10 minutes au plus par recherche. */
export const CHECK_EVERY_MS = 10 * 60_000;

const conflict = (message: string, code: string) =>
  new ConflictException({ statusCode: 409, error: 'Conflict', message, code });

type Row = {
  id: number;
  name: string;
  criteria: unknown;
  alert: saved_search_alert;
  alert_email: boolean;
  seen_at: Date;
  created_at: Date;
  updated_at: Date;
  version: number;
};

/**
 * Recherches enregistrées et alertes (6.9). 20 par compte (contrôlé sous verrou du compte),
 * critères validés et normalisés (`storableCriteria` : jamais de GPS exact), périodes relatives
 * recalculées à chaque exécution.
 *
 * Alertes : traitement groupé, persistant et idempotent (`processDue`). L'état de chaque résultat
 * (`saved_search_hit`) mémorise s'il était compatible au dernier passage : un résultat qui le
 * DEVIENT (publication, place libérée, modification) est signalé une fois ; un résultat déjà
 * connu ne l'est jamais de nouveau tant qu'il reste compatible. Au premier passage, les résultats
 * existants servent de base (aucune alerte rétroactive). Une notification par compte et par envoi
 * regroupe toutes ses recherches concordantes (un résultat commun n'est compté qu'une fois) ;
 * aucun envoi vide. Notification interne via `notify()` (déduplication, préférences), e-mail
 * seulement si une recherche concernée l'a demandé (outbox, adresse vérifiée).
 */
@Injectable()
export class SavedSearchService {
  private readonly logger = new Logger(SavedSearchService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly loader: CandidateLoader,
    private readonly vocabulary: VocabularyService,
    private readonly profiles: PersonalProfileService,
  ) {}

  private view(row: Row, newCount: number) {
    return {
      id: row.id,
      name: row.name,
      criteria: row.criteria as Record<string, string | string[]>,
      alert: row.alert,
      alertEmail: row.alert_email,
      newCount,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      version: row.version,
    };
  }

  async list(userId: number) {
    const rows = await this.prisma.saved_search.findMany({
      where: { user_id: userId },
      orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
    });
    if (!rows.length) return [];
    // Nouveaux résultats depuis la dernière consultation (une requête groupée)
    const counts = await this.prisma.$queryRaw<
      { search_id: number; n: bigint }[]
    >`
      SELECT h.search_id, COUNT(*) AS n
      FROM saved_search_hit h JOIN saved_search s ON s.id = h.search_id
      WHERE s.user_id = ${userId} AND h.active = 1 AND h.matched_at > s.seen_at
      GROUP BY h.search_id`;
    const byId = new Map(counts.map((c) => [Number(c.search_id), Number(c.n)]));
    return rows.map((r) => this.view(r, byId.get(r.id) ?? 0));
  }

  private name(raw: unknown) {
    const name = asText(raw).trim();
    if (!name || name.length > 80)
      throw new BadRequestException('Nom : 1 à 80 caractères');
    return name;
  }

  private alert(raw: unknown): saved_search_alert | undefined {
    if (raw === undefined) return undefined;
    if (!Object.values(saved_search_alert).includes(raw as saved_search_alert))
      throw new BadRequestException('Fréquence d’alerte invalide');
    return raw as saved_search_alert;
  }

  private criteria(raw: unknown) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
      throw new BadRequestException('Critères invalides');
    return storableCriteria(raw as Record<string, unknown>);
  }

  async create(
    userId: number,
    body: {
      name?: unknown;
      criteria?: unknown;
      alert?: unknown;
      alertEmail?: unknown;
    },
  ) {
    const data = {
      name: this.name(body.name),
      criteria: this.criteria(body.criteria),
      alert: this.alert(body.alert) ?? saved_search_alert.daily,
      alert_email: body.alertEmail === true,
    };
    const row = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM \`user\` WHERE id = ${userId} FOR UPDATE`;
      const count = await tx.saved_search.count({ where: { user_id: userId } });
      if (count >= MAX_SAVED_SEARCHES)
        throw conflict(
          `${MAX_SAVED_SEARCHES} recherches enregistrées au maximum.`,
          'SAVED_SEARCH_LIMIT',
        );
      return tx.saved_search.create({ data: { user_id: userId, ...data } });
    });
    this.profiles.invalidate(userId);
    await this.baseline(row.id).catch(() => undefined);
    return this.view(row, 0);
  }

  async update(
    userId: number,
    id: number,
    body: {
      name?: unknown;
      criteria?: unknown;
      alert?: unknown;
      alertEmail?: unknown;
      version?: unknown;
    },
  ) {
    if (!Number.isInteger(body.version))
      throw new BadRequestException('Version requise');
    const data: Record<string, unknown> = {};
    if (body.name !== undefined) data.name = this.name(body.name);
    if (body.criteria !== undefined)
      data.criteria = this.criteria(body.criteria);
    const alert = this.alert(body.alert);
    if (alert) data.alert = alert;
    if (body.alertEmail !== undefined)
      data.alert_email = body.alertEmail === true;
    const owned = await this.prisma.saved_search.findFirst({
      where: { id, user_id: userId },
    });
    if (!owned) throw new NotFoundException('Recherche introuvable');
    const { count } = await this.prisma.saved_search.updateMany({
      where: { id, user_id: userId, version: body.version as number },
      data: { ...data, version: { increment: 1 } },
    });
    if (!count)
      throw conflict(
        'La recherche a été modifiée entre-temps.',
        'STALE_SAVED_SEARCH',
      );
    if (data.criteria) {
      // Nouveaux critères : nouvelle base, sans alerte rétroactive
      await this.prisma.saved_search_hit.deleteMany({
        where: { search_id: id },
      });
      await this.baseline(id).catch(() => undefined);
    }
    this.profiles.invalidate(userId);
    const row = await this.prisma.saved_search.findUniqueOrThrow({
      where: { id },
    });
    return this.view(row, 0);
  }

  async duplicate(userId: number, id: number) {
    const source = await this.prisma.saved_search.findFirst({
      where: { id, user_id: userId },
    });
    if (!source) throw new NotFoundException('Recherche introuvable');
    return this.create(userId, {
      name: `${source.name.slice(0, 70)} (copie)`,
      criteria: source.criteria,
      alert: source.alert,
      alertEmail: source.alert_email,
    });
  }

  async remove(userId: number, id: number) {
    const { count } = await this.prisma.saved_search.deleteMany({
      where: { id, user_id: userId },
    });
    if (!count) throw new NotFoundException('Recherche introuvable');
    this.profiles.invalidate(userId);
  }

  async seen(userId: number, id: number) {
    // Tout résultat connu à cet instant devient vu, même horodaté à la seconde suivante
    // (`matchedAfterSeen`).
    const last = await this.prisma.saved_search_hit.aggregate({
      where: { search_id: id, search: { user_id: userId } },
      _max: { matched_at: true },
    });
    const now = new Date();
    const latest = last._max.matched_at;
    const { count } = await this.prisma.saved_search.updateMany({
      where: { id, user_id: userId },
      data: { seen_at: latest && latest > now ? latest : now },
    });
    if (!count) throw new NotFoundException('Recherche introuvable');
  }

  // ── Alertes ────────────────────────────────────────────────────────────────────────────────

  /** Clés des résultats compatibles d'une recherche, sur un jeu de candidats déjà chargé. */
  async matches(
    criteriaJson: unknown,
    candidates: Candidate[],
    now: Date,
  ): Promise<Set<string>> {
    const criteria = parseCriteria(
      { ...(criteriaJson as Record<string, unknown>), page: 1 },
      now,
    );
    const { tokens } = await this.vocabulary.variants(criteria.tokens);
    const { hits } = evaluate(candidates, criteria, tokens, now);
    return new Set(hits.map(resultKey));
  }

  /** Base initiale : résultats actuels mémorisés comme déjà connus (aucune alerte). */
  private async baseline(searchId: number, now = new Date()) {
    const search = await this.prisma.saved_search.findUnique({
      where: { id: searchId },
    });
    if (!search) return;
    const candidates = await this.loader.load({}, now);
    const keys = await this.matches(search.criteria, candidates, now);
    if (keys.size)
      await this.prisma.saved_search_hit.createMany({
        data: [...keys].map((k) => ({
          search_id: searchId,
          result_key: k,
          active: true,
          matched_at: now,
          notified_at: now,
        })),
        skipDuplicates: true,
      });
    await this.prisma.saved_search.update({
      where: { id: searchId },
      data: {
        next_check_at: new Date(now.getTime() + CHECK_EVERY_MS),
        seen_at: now,
      },
    });
  }

  /**
   * Passage périodique : réévalue les recherches dues (par lots, candidats chargés une fois),
   * met à jour l'état de compatibilité, puis envoie les alertes dues, regroupées par compte.
   */
  async processDue(now = new Date(), batch = 200) {
    const due = await this.prisma.saved_search.findMany({
      where: { next_check_at: { lte: now } },
      orderBy: [{ next_check_at: 'asc' }, { id: 'asc' }],
      take: batch,
    });
    let evaluated = 0;
    if (due.length) {
      const candidates = await this.loader.load({}, now);
      for (const search of due) {
        try {
          await this.refresh(search, candidates, now);
          evaluated++;
        } catch {
          this.logger.warn(`Recherche ${search.id} : évaluation interrompue`);
          await this.prisma.saved_search.update({
            where: { id: search.id },
            data: { next_check_at: new Date(now.getTime() + CHECK_EVERY_MS) },
          });
        }
      }
    }
    const sent = await this.sendAlerts(now);
    return { evaluated, sent };
  }

  private async refresh(
    search: { id: number; criteria: unknown; seen_at: Date },
    candidates: Candidate[],
    now: Date,
  ) {
    const searchId = search.id;
    const keys = await this.matches(search.criteria, candidates, now);
    // Colonnes à la seconde : un résultat apparu dans la seconde de la dernière consultation
    // serait compté comme déjà vu (`matched_at > seen_at` faux). Horodatage strictement après.
    const matchedAt = matchedAfterSeen(now, search.seen_at);
    const existing = await this.prisma.saved_search_hit.findMany({
      where: { search_id: searchId },
      select: { result_key: true, active: true },
    });
    const known = new Map(existing.map((h) => [h.result_key, h.active]));
    const fresh = [...keys].filter((k) => !known.has(k));
    const back = [...keys].filter((k) => known.get(k) === false);
    const gone = [...known]
      .filter(([k, active]) => active && !keys.has(k))
      .map(([k]) => k);
    await this.prisma.$transaction([
      this.prisma.saved_search_hit.createMany({
        data: fresh.map((k) => ({
          search_id: searchId,
          result_key: k,
          matched_at: matchedAt,
        })),
        skipDuplicates: true,
      }),
      this.prisma.saved_search_hit.updateMany({
        where: { search_id: searchId, result_key: { in: back } },
        data: { active: true, matched_at: matchedAt, notified_at: null },
      }),
      this.prisma.saved_search_hit.updateMany({
        where: { search_id: searchId, result_key: { in: gone } },
        data: { active: false },
      }),
      this.prisma.saved_search.update({
        where: { id: searchId },
        data: { next_check_at: new Date(now.getTime() + CHECK_EVERY_MS) },
      }),
    ]);
  }

  /** Alertes dues : une notification par compte, regroupant ses recherches concordantes. */
  async sendAlerts(now = new Date()) {
    const pending = await this.prisma.saved_search_hit.findMany({
      where: {
        active: true,
        notified_at: null,
        search: { alert: { not: saved_search_alert.off } },
      },
      select: {
        result_key: true,
        search: {
          select: {
            id: true,
            user_id: true,
            name: true,
            alert: true,
            alert_email: true,
            last_alert_at: true,
          },
        },
      },
      take: 5000,
    });
    const byUser = new Map<
      number,
      {
        searches: Map<number, (typeof pending)[number]['search']>;
        keys: Set<string>;
      }
    >();
    for (const p of pending) {
      const s = p.search;
      const elapsed = s.last_alert_at
        ? now.getTime() - s.last_alert_at.getTime()
        : Infinity;
      if (elapsed < ALERT_PERIOD_MS[s.alert]) continue;
      const entry = byUser.get(s.user_id) ?? {
        searches: new Map(),
        keys: new Set<string>(),
      };
      entry.searches.set(s.id, s);
      entry.keys.add(p.result_key);
      byUser.set(s.user_id, entry);
    }
    let sent = 0;
    for (const [userId, { searches, keys }] of byUser) {
      const ids = [...searches.keys()];
      const names = [...searches.values()].map((s) => `« ${s.name} »`);
      const count = keys.size;
      if (!count) continue;
      const email = [...searches.values()].some((s) => s.alert_email);
      await this.prisma.$transaction(async (tx) => {
        await notify(tx, [
          {
            userId,
            kind: 'saved_search_alert',
            title:
              count > 1
                ? `${count} nouveaux résultats pour vos recherches`
                : 'Nouveau résultat pour vos recherches',
            body: `Recherches concernées : ${names.slice(0, 3).join(', ')}${names.length > 3 ? '…' : ''}.`,
            link: '/mes-recherches',
            resourceType: 'saved_search',
            resourceId: ids[0],
            eventId: null,
            dedupeKey: `saved-search:${ids.join('-').slice(0, 60)}:${Math.floor(now.getTime() / 60_000)}`,
            email,
          },
        ]);
        await tx.saved_search_hit.updateMany({
          where: { search_id: { in: ids }, active: true, notified_at: null },
          data: { notified_at: now },
        });
        await tx.saved_search.updateMany({
          where: { id: { in: ids } },
          data: { last_alert_at: now },
        });
      });
      sent++;
    }
    return sent;
  }
}

/**
 * Horodatage d'un nouveau résultat : seconde entière (précision des colonnes DATETIME(0),
 * indépendante de l'arrondi ou de la troncature du serveur), au moins une seconde après
 * la dernière consultation.
 */
export function matchedAfterSeen(now: Date, seenAt: Date): Date {
  const sec = Math.floor(now.getTime() / 1000) * 1000;
  const afterSeen = (Math.floor(seenAt.getTime() / 1000) + 1) * 1000;
  return new Date(Math.max(sec, afterSeen));
}
