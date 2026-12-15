import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import type { Prisma } from 'prisma/generated/prisma/client';
import {
  event_media_status,
  organization_status,
  skill_status,
} from 'prisma/generated/prisma/enums';
import { CandidateLoader, DISCOVERABLE } from './candidate-loader.service';
import {
  defaultSort,
  evaluate,
  sortHits,
  type Candidate,
  type EventHit,
  type Hit,
  type SlotHit,
  type TokenVariants,
} from './discovery-engine';
import { normalizeText, tokenize } from './discovery-rules';
import { haversineKm, inBBox, roundCoord } from './geo';
import { PersonalProfileService } from './personal-profile.service';
import { hitCategories, recommendationScore } from './recommendation';
import {
  hasSlotCriteria,
  parseCriteria,
  RADII,
  type Criteria,
} from './search-criteria';
import { VocabularyService } from './vocabulary.service';

export interface CardImage {
  mediaId: number | null;
  url: string | null;
  alt: string | null;
}

/** Au-delà de ce nombre de points, la carte reçoit des regroupements calculés par le serveur. */
export const MAP_POINT_LIMIT = 2000;

/**
 * Recherche, suggestions, carte, aperçus et événements similaires (lot 8, 6.3 à 6.7, 6.15).
 * Lecture seule ; résultats jamais persistés. Visibilité publique appliquée à chaque requête
 * (`DISCOVERABLE`) ; un compte connecté reçoit seulement en plus l'état de ses favoris.
 */
@Injectable()
export class DiscoveryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly loader: CandidateLoader,
    private readonly vocabulary: VocabularyService,
    private readonly profiles: PersonalProfileService,
  ) {}

  // ── Recherche ──────────────────────────────────────────────────────────────────────────────

  /** Évalue des critères : présélection SQL, moteur en mémoire, tri total. */
  async run(criteria: Criteria, userId: number | null, now = new Date()) {
    const { tokens, corrections } = await this.vocabulary.variants(
      criteria.tokens,
    );
    const candidates = await this.loader.load({ criteria, tokens }, now);
    const { hits, unlocated } = evaluate(candidates, criteria, tokens, now);
    let sort = defaultSort(criteria);
    if (sort === 'compatibility') {
      if (userId) {
        const { profile } = await this.profiles.get(userId);
        for (const h of hits) h.score = recommendationScore(h, profile, now);
      } else sort = 'date';
    }
    if (sort === 'distance' && !criteria.center && !criteria.area)
      sort = 'date';
    return { hits: sortHits(hits, sort), unlocated, corrections, tokens };
  }

  async search(raw: Record<string, unknown>, userId: number | null) {
    const now = new Date();
    const criteria = parseCriteria(raw, now);
    const paged = await this.sqlPaged(criteria, userId, now);
    if (paged) return paged;
    const { hits, unlocated, corrections } = await this.run(
      criteria,
      userId,
      now,
    );
    const total = hits.length;
    const pages = Math.max(1, Math.ceil(total / criteria.limit));
    const slice = hits.slice(
      (criteria.page - 1) * criteria.limit,
      criteria.page * criteria.limit,
    );
    const items = await this.present(slice, userId);
    return {
      mode: criteria.mode,
      total,
      page: criteria.page,
      pageSize: criteria.limit,
      pages,
      items,
      unlocated,
      corrections,
      widen: total === 0 ? this.widen(criteria) : [],
    };
  }

  /**
   * Chemin SQL (correctif avant migration) : sans texte ni critère de mission/créneau, en mode
   * événements, filtres, tri et pagination sont faits par MariaDB (`COUNT` + `ORDER BY start|
   * published_at, id` + `LIMIT/OFFSET`) ; seuls les 20 événements de la page sont chargés en
   * détail. Avec une zone géographique : projection légère (identifiant, dates, coordonnées de
   * l'événement et des missions) présélectionnée par rectangle en SQL, distance exacte calculée,
   * puis chargement de la seule page. Texte (pertinence, fautes) et critères de créneau gardent
   * le moteur complet, sur un ensemble déjà réduit par SQL. null = chemin non applicable.
   */
  private async sqlPaged(c: Criteria, userId: number | null, now: Date) {
    if (c.mode !== 'events' || c.tokens.length || hasSlotCriteria(c))
      return null;
    let sort = c.sort ?? 'date';
    if (sort === 'distance' && !c.area) sort = 'date';
    if (sort !== 'date' && sort !== 'newest' && sort !== 'distance')
      return null;
    const where = this.loader.where({ criteria: c });
    const skip = (c.page - 1) * c.limit;
    let total: number;
    let pageIds: number[];
    let unlocated = 0;
    const distances = new Map<number, number | null>();
    const orderBy: Prisma.eventOrderByWithRelationInput[] =
      sort === 'newest'
        ? [{ published_at: 'desc' }, { id: 'asc' }]
        : [{ start: 'asc' }, { id: 'asc' }];
    if (!c.area) {
      const [count, rows] = await Promise.all([
        this.prisma.event.count({ where }),
        this.prisma.event.findMany({
          where,
          orderBy,
          skip,
          take: c.limit,
          select: { id: true },
        }),
      ]);
      total = count;
      pageIds = rows.map((r) => r.id);
    } else {
      const coords = { select: { latitude: true, longitude: true } };
      const rows = await this.prisma.event.findMany({
        where,
        orderBy,
        select: {
          id: true,
          address: coords,
          task: { select: { address: coords } },
        },
      });
      const center = c.center ?? {
        lat: (c.area.minLat + c.area.maxLat) / 2,
        lng: (c.area.minLng + c.area.maxLng) / 2,
      };
      const kept: { id: number; d: number; i: number }[] = [];
      rows.forEach((r, i) => {
        const places = [r.address, ...r.task.map((t) => t.address)]
          .filter(
            (a): a is { latitude: number; longitude: number } =>
              !!a && a.latitude !== null && a.longitude !== null,
          )
          .map((a) => ({ lat: a.latitude, lng: a.longitude }));
        if (!places.length) {
          unlocated++;
          return;
        }
        const inside = places.filter(
          (p) =>
            inBBox(p, c.area!) &&
            (!c.radiusKm || c.bboxOnly || haversineKm(center, p) <= c.radiusKm),
        );
        if (!inside.length) return;
        kept.push({
          id: r.id,
          d: Math.min(...inside.map((p) => haversineKm(center, p))),
          i,
        });
      });
      if (sort === 'distance') kept.sort((a, b) => a.d - b.d || a.i - b.i);
      total = kept.length;
      const page = kept.slice(skip, skip + c.limit);
      pageIds = page.map((k) => k.id);
      for (const k of page) distances.set(k.id, Math.round(k.d * 10) / 10);
    }
    const candidates = await this.loader.load({ ids: pageIds }, now);
    const byId = new Map(candidates.map((x) => [x.id, x]));
    const hits: EventHit[] = [];
    for (const id of pageIds) {
      const cand = byId.get(id);
      if (!cand) continue;
      const hit =
        (evaluate([cand], c, [], now).hits[0] as EventHit | undefined) ??
        this.wholeEvent(cand, now);
      if (distances.has(id)) hit.distanceKm = distances.get(id)!;
      hits.push(hit);
    }
    return {
      mode: c.mode,
      total,
      page: c.page,
      pageSize: c.limit,
      pages: Math.max(1, Math.ceil(total / c.limit)),
      items: await this.present(hits, userId),
      unlocated,
      corrections: [] as { from: string; to: string }[],
      widen: total === 0 ? this.widen(c) : [],
    };
  }

  /** Suggestions d'élargissement quand rien ne correspond (6.4). */
  private widen(c: Criteria) {
    const out: {
      key: string;
      label: string;
      params: Record<string, string | null>;
    }[] = [];
    if (c.radiusKm && !c.bboxOnly) {
      const next = RADII.find((r) => r > c.radiusKm!);
      if (next)
        out.push({
          key: 'radius',
          label: `Élargir à ${next} km`,
          params: { radius: String(next) },
        });
    }
    if (c.bboxOnly)
      out.push({
        key: 'bbox',
        label: 'Rechercher partout',
        params: { bbox: null },
      });
    if (c.period)
      out.push({
        key: 'period',
        label: 'Toutes les dates',
        params: { period: null, from: null, to: null },
      });
    if (c.availability !== 'all')
      out.push({
        key: 'availability',
        label: 'Inclure les missions complètes',
        params: { availability: null },
      });
    const families: [keyof Criteria, string][] = [
      ['categories', 'Toutes les catégories'],
      ['skills', 'Toutes les compétences'],
      ['types', "Tous les types d'événement"],
      ['urgency', 'Toutes les urgences'],
      ['practical', 'Sans informations pratiques'],
      ['duration', 'Toutes les durées'],
      ['timeOfDay', 'Tous les horaires'],
      ['phase', 'Toutes les phases'],
    ];
    for (const [key, label] of families)
      if ((c[key] as unknown[]).length)
        out.push({ key, label, params: { [key]: null } });
    if (c.q)
      out.push({
        key: 'q',
        label: 'Sans le texte recherché',
        params: { q: null },
      });
    return out.slice(0, 4);
  }

  // ── Présentation (cartes) ──────────────────────────────────────────────────────────────────

  async present(hits: Hit[], userId: number | null) {
    const eventIds = [...new Set(hits.map((h) => h.candidate.id))];
    const slotIds = hits
      .filter((h): h is SlotHit => h.kind === 'slot')
      .map((h) => h.view.slot.id);
    const [images, favorites] = await Promise.all([
      this.images(eventIds),
      this.favoriteFlags(userId, eventIds, slotIds),
    ]);
    return hits.map((h) =>
      h.kind === 'event'
        ? this.eventCard(
            h,
            images.get(h.candidate.id) ?? null,
            favorites.events.has(h.candidate.id),
          )
        : this.missionCard(
            h,
            images.get(h.candidate.id) ?? null,
            favorites.slots.has(h.view.slot.id),
          ),
    );
  }

  eventCard(h: EventHit, image: CardImage | null, favorite: boolean) {
    const c = h.candidate;
    const open = h.slots.filter((v) => v.availability === 'open');
    const place = h.matched.find((v) => v.place)?.place ?? c.place;
    return {
      id: c.id,
      name: c.name,
      demo: c.demo ?? false,
      status: c.status,
      start: c.start,
      end: c.end,
      timezone: c.timezone,
      organization: c.organization,
      types: c.types,
      categories: hitCategories(h),
      city: place?.city ?? null,
      distanceKm: h.distanceKm,
      located: !!c.place || c.tasks.some((t) => !!t.place),
      freeSeats: h.freeSeats,
      hasMissions: h.slots.length > 0,
      full: h.slots.length > 0 && open.length === 0,
      waitlist: h.slots.some((v) => v.availability === 'full'),
      urgency: h.urgency,
      image,
      favorite,
    };
  }

  missionCard(h: SlotHit, image: CardImage | null, favorite: boolean) {
    const c = h.candidate;
    const { slot, task } = h.view;
    return {
      slotId: slot.id,
      taskId: task.id,
      name: task.name,
      description: task.description ? task.description.slice(0, 280) : null,
      phase: task.phase,
      category: task.categories.length === 1 ? task.categories[0] : null,
      categories: task.categories,
      start: slot.start,
      end: slot.end,
      durationMinutes: Math.round(
        (slot.end.getTime() - slot.start.getTime()) / 60_000,
      ),
      event: {
        id: c.id,
        name: c.name,
        demo: c.demo ?? false,
        timezone: c.timezone,
        types: c.types,
        organization: c.organization,
        image,
      },
      city: h.view.place?.city ?? null,
      distanceKm: h.distanceKm,
      specificAddress: !!task.place,
      capacity: slot.capacity,
      freeSeats: h.view.availability === 'open' ? slot.free : 0,
      availability: h.view.availability,
      urgency: h.urgency,
      skills: task.skills,
      practical: h.view.practical,
      favorite,
    };
  }

  /** Couverture : première photo disponible de la galerie, sinon ancienne image externe. */
  async images(eventIds: number[]): Promise<Map<number, CardImage>> {
    const map = new Map<number, CardImage>();
    if (!eventIds.length) return map;
    const [media, legacy] = await Promise.all([
      this.prisma.event_media.findMany({
        where: {
          event_id: { in: eventIds },
          status: event_media_status.available,
        },
        orderBy: [{ event_id: 'asc' }, { position: 'asc' }, { id: 'asc' }],
        select: { id: true, event_id: true, alt: true },
      }),
      this.prisma.media_association.findMany({
        where: { event_id: { in: eventIds } },
        orderBy: { id: 'asc' },
        select: { event_id: true, url: true, title: true },
      }),
    ]);
    for (const m of media)
      if (!map.has(m.event_id))
        map.set(m.event_id, { mediaId: m.id, url: null, alt: m.alt });
    for (const l of legacy)
      if (
        l.event_id !== null &&
        !map.has(l.event_id) &&
        /^https:\/\//.test(l.url)
      )
        map.set(l.event_id, { mediaId: null, url: l.url, alt: l.title });
    return map;
  }

  async favoriteFlags(
    userId: number | null,
    eventIds: number[],
    slotIds: number[],
  ) {
    if (!userId) return { events: new Set<number>(), slots: new Set<number>() };
    const [events, slots]: [{ event_id: number }[], { slot_id: number }[]] =
      await Promise.all([
        eventIds.length
          ? this.prisma.favorite_event.findMany({
              where: { user_id: userId, event_id: { in: eventIds } },
              select: { event_id: true },
            })
          : [],
        slotIds.length
          ? this.prisma.favorite_slot.findMany({
              where: { user_id: userId, slot_id: { in: slotIds } },
              select: { slot_id: true },
            })
          : [],
      ]);
    return {
      events: new Set(events.map((e) => e.event_id)),
      slots: new Set(slots.map((s) => s.slot_id)),
    };
  }

  // ── Carte ──────────────────────────────────────────────────────────────────────────────────

  /**
   * Points de la carte (6.6, 6.15) : même prédicat métier que la liste, données minimales.
   * Un point par événement localisé + un point par adresse spécifique de mission. Au-delà de
   * `MAP_POINT_LIMIT`, regroupement serveur par grille selon le zoom (aucune troncature
   * silencieuse : le total et les effectifs des groupes sont exacts).
   */
  async map(raw: Record<string, unknown>, userId: number | null) {
    const now = new Date();
    const criteria = parseCriteria(raw, now);
    const zoom = Math.min(20, Math.max(0, Number(raw.zoom ?? 6) || 6));
    const { hits, unlocated } = await this.run(criteria, userId, now);
    type Point = {
      kind: 'event' | 'mission';
      eventId: number;
      slotIds: number[];
      lat: number;
      lng: number;
      name: string;
      demo?: boolean;
      urgency: Hit['urgency'];
      freeSeats: number;
      specificAddress: boolean;
      /** Début (événement, ou premier créneau de la mission) : liste des points superposés */
      start: string | null;
      organizationName: string | null;
    };
    const points = new Map<string, Point>();
    const add = (key: string, p: Point) => {
      const existing = points.get(key);
      if (existing) {
        existing.slotIds.push(...p.slotIds);
        existing.freeSeats += p.freeSeats;
        if (p.start && (!existing.start || p.start < existing.start))
          existing.start = p.start;
      } else points.set(key, p);
    };
    for (const h of hits) {
      const c = h.candidate;
      const views =
        h.kind === 'slot' ? [h.view] : h.matched.length ? h.matched : [];
      if (c.place && (h.kind === 'event' || !h.view.task.place))
        add(`e:${c.id}`, {
          kind: 'event',
          eventId: c.id,
          slotIds: views.filter((v) => !v.task.place).map((v) => v.slot.id),
          lat: c.place.lat,
          lng: c.place.lng,
          name: c.name,
          demo: c.demo || undefined,
          urgency: h.urgency,
          freeSeats: h.kind === 'event' ? h.freeSeats : h.freeSeats,
          specificAddress: false,
          start: c.start ? c.start.toISOString() : null,
          organizationName: c.organization?.name ?? null,
        });
      for (const v of views)
        if (v.task.place)
          add(`m:${c.id}:${v.task.place.addressId}`, {
            kind: 'mission',
            eventId: c.id,
            slotIds: [v.slot.id],
            lat: v.task.place.lat,
            lng: v.task.place.lng,
            name: `${v.task.name} — ${c.name}`,
            demo: c.demo || undefined,
            urgency: v.urgency,
            freeSeats: v.availability === 'open' ? v.slot.free : 0,
            specificAddress: true,
            start: v.slot.start.toISOString(),
            organizationName: c.organization?.name ?? null,
          });
    }
    const list = [...points.values()];
    if (list.length <= MAP_POINT_LIMIT)
      return {
        total: hits.length,
        clustered: false,
        unlocated,
        points: list,
        clusters: [],
      };
    // Grille : cellule ≈ 1/8 de tuile au zoom courant
    const cell = 360 / 2 ** zoom / 8;
    const grid = new Map<string, { lat: number; lng: number; count: number }>();
    for (const p of list) {
      const key = `${Math.floor(p.lat / cell)}:${Math.floor(p.lng / cell)}`;
      const g = grid.get(key);
      if (g) {
        g.lat += p.lat;
        g.lng += p.lng;
        g.count++;
      } else grid.set(key, { lat: p.lat, lng: p.lng, count: 1 });
    }
    return {
      total: hits.length,
      clustered: true,
      unlocated,
      points: [] as Point[],
      clusters: [...grid.values()].map((g) => ({
        lat: roundCoord(g.lat / g.count, 4),
        lng: roundCoord(g.lng / g.count, 4),
        count: g.count,
      })),
    };
  }

  /** Aperçu d'un événement découvrable (clic sur un marqueur). */
  async preview(eventId: number, userId: number | null) {
    const now = new Date();
    const [candidate] = await this.loader.load({ ids: [eventId] }, now);
    if (!candidate) throw new NotFoundException('Événement introuvable');
    const hit = this.wholeEvent(candidate, now);
    const [card] = await this.present([hit], userId);
    return card;
  }

  wholeEvent(c: Candidate, now: Date): EventHit {
    const all = evaluate([c], parseCriteria({}, now), [], now)
      .hits[0] as EventHit;
    return all;
  }

  /** Événements similaires (mêmes types, catégories ou association), à venir, ≤ 8. */
  async similar(eventId: number, userId: number | null) {
    const now = new Date();
    const source = await this.prisma.event.findFirst({
      where: { id: eventId, ...DISCOVERABLE },
      select: {
        organization_id: true,
        event_domain: { select: { domain_name: true } },
        task: {
          select: {
            task_skill_category: { select: { skill_CATEGORY_NAME: true } },
          },
        },
      },
    });
    if (!source) return [];
    const types = source.event_domain.map((d) => d.domain_name);
    const categories = [
      ...new Set(
        source.task.flatMap((t) =>
          t.task_skill_category.map((c) => c.skill_CATEGORY_NAME),
        ),
      ),
    ];
    const candidates = (await this.loader.loadAllCached()).filter(
      (c) => c.id !== eventId,
    );
    const { hits } = evaluate(candidates, parseCriteria({}, now), [], now);
    const scored = (hits as EventHit[])
      .map((h) => {
        let s = 0;
        if (h.candidate.types.some((t) => types.includes(t))) s += 3;
        if (hitCategories(h).some((c) => categories.includes(c))) s += 2;
        if (h.candidate.organization?.id === source.organization_id) s += 1;
        return { h, s };
      })
      .filter((x) => x.s > 0)
      .sort(
        (a, b) =>
          b.s - a.s ||
          a.h.dateKey - b.h.dateKey ||
          a.h.candidate.id - b.h.candidate.id,
      )
      .slice(0, 8)
      .map((x) => x.h);
    return this.present(scored, userId);
  }

  // ── Suggestions, référentiels ──────────────────────────────────────────────────────────────

  /** Suggestions dès 2 caractères, groupées, 10 au plus (6.3, 6.15). */
  async suggest(rawQ: string) {
    const q = (rawQ ?? '').trim().slice(0, 120);
    const empty = { events: [], organizations: [], missions: [], terms: [] };
    if (normalizeText(q).length < 2) return empty;
    const words = tokenize(q);
    const { tokens } = await this.vocabulary.variants(words);
    const like = (field: 'name') =>
      tokens.map((variants) => ({
        OR: variants.map(({ word }) => ({ [field]: { contains: word } })),
      }));
    const [events, organizations, missions] = await Promise.all([
      this.prisma.event.findMany({
        where: { AND: [DISCOVERABLE, ...like('name')] },
        select: { id: true, name: true, address: { select: { city: true } } },
        orderBy: [{ start: 'asc' }, { id: 'asc' }],
        take: 4,
      }),
      this.prisma.organization.findMany({
        where: { status: organization_status.active, AND: like('name') },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
        take: 3,
      }),
      this.prisma.task.findMany({
        where: { AND: [{ event: DISCOVERABLE }, ...like('name')] },
        select: {
          id: true,
          name: true,
          event: { select: { id: true, name: true } },
        },
        orderBy: { start: 'asc' },
        take: 3,
      }),
    ]);
    const used = events.length + organizations.length + missions.length;
    const terms =
      used < 10 ? await this.vocabulary.terms(q, Math.min(3, 10 - used)) : [];
    return {
      events: events.map((e) => ({
        id: e.id,
        name: e.name ?? '',
        city: e.address?.city ?? null,
      })),
      organizations,
      missions: missions.map((m) => ({
        taskId: m.id,
        name: m.name,
        eventId: m.event.id,
        eventName: m.event.name ?? '',
      })),
      terms,
    };
  }

  async filters() {
    const [domains, categories, skills] = await Promise.all([
      this.prisma.domain.findMany({
        select: { name: true },
        orderBy: { name: 'asc' },
      }),
      this.prisma.skill_category.findMany({
        where: { archived_at: null },
        select: { name: true, label: true },
        orderBy: { name: 'asc' },
      }),
      this.prisma.skill.findMany({
        where: { status: skill_status.approved },
        select: { name: true },
        orderBy: { name: 'asc' },
        take: 500,
      }),
    ]);
    const names = domains.map((d) => d.name);
    return {
      types: names,
      domains: names,
      categories: categories.map((c) => ({
        name: c.name,
        label: c.label ?? c.name,
      })),
      skills: skills.map((s) => s.name),
    };
  }

  /** Associations actives pour le filtre multisélection (jamais un annuaire : 10 au plus). */
  async organizations(rawQ: string) {
    const q = (rawQ ?? '').trim().slice(0, 100);
    return this.prisma.organization.findMany({
      where: {
        status: organization_status.active,
        ...(q ? { name: { contains: q } } : { event: { some: DISCOVERABLE } }),
      },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
      take: 10,
    });
  }

  /** Utilisé par l'accueil et les alertes : candidats chargés une fois, évalués plusieurs fois. */
  async loadAll(now = new Date()) {
    return this.loader.load({}, now);
  }

  tokenVariants(q: string): Promise<{ tokens: TokenVariants[] }> {
    return this.vocabulary.variants(tokenize(q));
  }
}
