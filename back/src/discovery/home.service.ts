import { asText } from './discovery-rules';
import { Injectable } from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import {
  assignment_status,
  reconfirmation_status,
  task_slot_status,
  user_apply_task_state,
  waitlist_offer_status,
} from 'prisma/generated/prisma/enums';
import { ResourceAccessService } from 'src/auth/access/resource-access.service';
import { ReviewQueryService } from 'src/review/review-query.service';
import { CandidateLoader } from './candidate-loader.service';
import {
  evaluate,
  sortHits,
  type Candidate,
  type EventHit,
  type Hit,
  type SlotHit,
} from './discovery-engine';
import { DiscoveryService } from './discovery.service';
import { isValidLatLng, roundCoord, type LatLng } from './geo';
import {
  PersonalProfileService,
  type DiscoveryPrefs,
} from './personal-profile.service';
import {
  diversify,
  hitCategories,
  recommendationScore,
  type PersonalProfile,
} from './recommendation';
import { parseCriteria } from './search-criteria';

export const SECTION_SIZE = 12;
const PRIORITY = 3;
/** Sections automatiques désactivées avec la personnalisation (favoris, suivis et recherches restent). */
const AUTOMATIC = new Set([
  'recommended',
  'preferred-missions',
  'skills',
  'similar',
]);

interface Built {
  key: string;
  title: string;
  kind: 'events' | 'missions';
  hits: Hit[];
  seeAll: Record<string, string> | null;
  exempt?: boolean;
}

interface Context {
  now: Date;
  candidates: Candidate[];
  location:
    | (LatLng & {
        radiusKm: number;
        label: string | null;
        source: 'query' | 'place';
      })
    | null;
  profile: PersonalProfile | null;
  prefs: DiscoveryPrefs | null;
  userId: number | null;
  labels: Map<string, string>;
}

/**
 * Accueil dynamique (6.2, 6.13). Base publique commune ; un compte connecté reçoit en plus ses
 * sections personnelles (si la personnalisation est active), ses raccourcis selon ses capacités
 * réelles et sa prochaine mission. Toutes les sections sont calculées en mémoire sur un même jeu
 * de candidats (cache public 60 s), ≤ 12 éléments, diversifiées (associations, types, répétitions),
 * sections vides jamais renvoyées. Rien n'est persisté : ni résultat, ni carrousel.
 */
@Injectable()
export class HomeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly loader: CandidateLoader,
    private readonly discovery: DiscoveryService,
    private readonly profiles: PersonalProfileService,
    private readonly reviews: ReviewQueryService,
  ) {}

  private async context(
    query: Record<string, unknown>,
    userId: number | null,
  ): Promise<Context> {
    const now = new Date();
    const [candidates, labels, personal] = await Promise.all([
      this.loader.loadAllCached(),
      this.loader.labels(),
      userId ? this.profiles.get(userId) : null,
    ]);
    let location: Context['location'] = null;
    const lat = Number(query.lat);
    const lng = Number(query.lng);
    if (query.lat !== undefined && isValidLatLng(lat, lng))
      location = {
        lat: roundCoord(lat),
        lng: roundCoord(lng),
        radiusKm: 20,
        label: query.place ? asText(query.place).slice(0, 120) : null,
        source: 'query',
      };
    else if (userId) {
      const place = await this.prisma.user_place.findFirst({
        where: { user_id: userId },
        orderBy: [{ is_primary: 'desc' }, { id: 'asc' }],
      });
      if (place)
        location = {
          lat: place.latitude,
          lng: place.longitude,
          radiusKm: place.radius_km,
          label: place.label,
          source: 'place',
        };
    }
    return {
      now,
      candidates,
      location,
      profile: personal?.profile ?? null,
      prefs: personal?.prefs ?? null,
      userId,
      labels,
    };
  }

  private run(ctx: Context, raw: Record<string, unknown>) {
    const criteria = parseCriteria(raw, ctx.now);
    return evaluate(ctx.candidates, criteria, [], ctx.now).hits;
  }

  /** Toutes les sections possibles, dans l'ordre par défaut, avant diversification. */
  private async build(ctx: Context): Promise<Built[]> {
    const out: Built[] = [];
    const p = ctx.profile;
    const personal = !!p && ctx.prefs?.personalization !== false;
    const loc = ctx.location;
    const events = (
      raw: Record<string, unknown>,
      sort: Parameters<typeof sortHits>[1],
    ) => sortHits(this.run(ctx, raw), sort) as EventHit[];
    const notEngaged = (h: Hit) => !p || !p.engagedEvents.has(h.candidate.id);
    const scored = <H extends Hit>(hits: H[]) => {
      if (!p) return hits;
      for (const h of hits) h.score = recommendationScore(h, p, ctx.now);
      return sortHits(hits, 'compatibility');
    };

    if (personal && p) {
      const recommended = scored(events({}, 'date').filter(notEngaged)).filter(
        (h) => (h.score ?? 0) > 0,
      );
      out.push({
        key: 'recommended',
        title: 'Recommandés pour vous',
        kind: 'events',
        hits: recommended,
        seeAll: { sort: 'compatibility' },
      });
    }
    if (loc) {
      const geo = { lat: loc.lat, lng: loc.lng, radius: loc.radiusKm };
      out.push({
        key: 'nearby',
        title: loc.label ? `Près de ${loc.label}` : 'Près de vous',
        kind: 'events',
        hits: events(geo, 'distance'),
        seeAll: {
          lat: String(loc.lat),
          lng: String(loc.lng),
          radius: String(loc.radiusKm),
          sort: 'distance',
          ...(loc.label ? { place: loc.label } : {}),
        },
      });
    }
    out.push({
      key: 'urgent',
      title: 'Besoin urgent de bénévoles',
      kind: 'events',
      hits: events({ urgency: 'urgent,needed' }, 'urgency'),
      seeAll: { urgency: 'urgent,needed', sort: 'urgency' },
    });
    if (p && p.followedOrgs.size) {
      const ids = [...p.followedOrgs];
      out.push({
        key: 'followed',
        title: 'Associations que vous suivez',
        kind: 'events',
        hits: events({ organizations: ids.slice(0, 30).join(',') }, 'date'),
        seeAll: { organizations: ids.slice(0, 30).join(',') },
        exempt: true,
      });
    }
    if (p && p.favoriteEvents.size)
      out.push({
        key: 'favorites',
        title: 'Vos favoris',
        kind: 'events',
        hits: events({}, 'date').filter((h) =>
          p.favoriteEvents.has(h.candidate.id),
        ),
        seeAll: null,
        exempt: true,
      });
    if (personal && p && p.preferredCategories.size) {
      const cats = [...p.preferredCategories];
      out.push({
        key: 'preferred-missions',
        title: 'Missions qui vous attirent',
        kind: 'missions',
        hits: scored(
          this.run(ctx, {
            mode: 'missions',
            categories: cats.join(','),
            availability: 'available',
          }) as SlotHit[],
        ).filter(notEngaged),
        seeAll: {
          mode: 'missions',
          categories: cats.join(','),
          availability: 'available',
        },
      });
    }
    if (personal && p && p.skills.size) {
      const skills = [...p.skills].slice(0, 30);
      out.push({
        key: 'skills',
        title: 'Selon vos compétences',
        kind: 'missions',
        hits: scored(
          this.run(ctx, {
            mode: 'missions',
            skills: skills.join(','),
            availability: 'available',
          }) as SlotHit[],
        ).filter(notEngaged),
        seeAll: {
          mode: 'missions',
          skills: skills.join(','),
          availability: 'available',
        },
      });
    }
    if (p) {
      const saved = await this.prisma.saved_search.findMany({
        where: { user_id: p.userId },
        select: { criteria: true },
        take: 5,
        orderBy: { updated_at: 'desc' },
      });
      const keys = new Map<number, EventHit>();
      const fresh = ctx.now.getTime() - 14 * 86_400_000;
      for (const s of saved) {
        try {
          const raw = {
            ...(s.criteria as Record<string, unknown>),
            mode: 'events',
          };
          for (const h of this.run(ctx, raw) as EventHit[])
            if ((h.candidate.publishedAt?.getTime() ?? 0) >= fresh)
              keys.set(h.candidate.id, h);
        } catch {
          /* critères devenus invalides : ignorés */
        }
      }
      if (saved.length)
        out.push({
          key: 'saved-searches',
          title: 'Nouveautés de vos recherches',
          kind: 'events',
          hits: sortHits([...keys.values()], 'newest'),
          seeAll: null,
        });
    }
    if (personal && p && (p.pastTypes.size || p.pastOrgs.size))
      out.push({
        key: 'similar',
        title: 'Proches de vos participations',
        kind: 'events',
        hits: events({}, 'date').filter(
          (h) =>
            notEngaged(h) &&
            (h.candidate.types.some((t) => p.pastTypes.has(t)) ||
              (h.candidate.organization &&
                p.pastOrgs.has(h.candidate.organization.id))),
        ),
        seeAll: null,
      });
    out.push({
      key: 'upcoming',
      title: 'Prochains événements',
      kind: 'events',
      hits: events({}, 'date'),
      seeAll: { sort: 'date' },
    });
    const recent = ctx.now.getTime() - 14 * 86_400_000;
    out.push({
      key: 'new',
      title: 'Nouveautés',
      kind: 'events',
      hits: events({}, 'newest').filter(
        (h) => (h.candidate.publishedAt?.getTime() ?? 0) >= recent,
      ),
      seeAll: { sort: 'newest' },
    });
    // Types d'événement et catégories de mission les plus représentés (3 chacun)
    const all = events({}, 'date');
    const typeCount = new Map<string, number>();
    for (const h of all)
      for (const t of h.candidate.types)
        typeCount.set(t, (typeCount.get(t) ?? 0) + 1);
    for (const [type] of [...typeCount]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 3))
      out.push({
        key: `type:${type}`,
        title: `Événements ${type}`,
        kind: 'events',
        hits: all.filter((h) => h.candidate.types.includes(type)),
        seeAll: { types: type },
      });
    const missions = sortHits(
      this.run(ctx, { mode: 'missions', availability: 'available' }),
      'date',
    ) as SlotHit[];
    const catCount = new Map<string, number>();
    for (const h of missions)
      for (const c of hitCategories(h))
        catCount.set(c, (catCount.get(c) ?? 0) + 1);
    for (const [cat] of [...catCount]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 3))
      out.push({
        key: `category:${cat}`,
        title: `Missions : ${ctx.labels.get(cat) ?? cat}`,
        kind: 'missions',
        hits: missions.filter((h) => h.view.task.categories.includes(cat)),
        seeAll: {
          mode: 'missions',
          categories: cat,
          availability: 'available',
        },
      });
    return out;
  }

  /** Ordre (choix manuel éventuel), diversification, sections vides retirées. */
  private async compose(ctx: Context) {
    const built = await this.build(ctx);
    const manual = ctx.prefs?.homeSections;
    let ordered = built;
    if (manual) {
      const byKey = new Map(built.map((b) => [b.key, b]));
      ordered = manual.map((k) => byKey.get(k)).filter((b): b is Built => !!b);
    } else if (ctx.prefs?.personalization === false)
      ordered = built.filter((b) => !AUTOMATIC.has(b.key));
    const seen = new Map<number, number>();
    const sections: Built[] = [];
    for (const b of ordered) {
      const hits = diversify(b.hits, SECTION_SIZE, seen, { exempt: b.exempt });
      if (hits.length) sections.push({ ...b, hits });
    }
    return {
      sections,
      available: built.map((b) => ({ key: b.key, title: b.title })),
    };
  }

  private async present(sections: Built[], userId: number | null) {
    const presented = await this.discovery.present(
      sections.flatMap((s) => s.hits),
      userId,
    );
    let i = 0;
    return sections.map((s) => ({
      key: s.key,
      title: s.title,
      kind: s.kind,
      items: presented.slice(i, (i += s.hits.length)),
      seeAll: s.seeAll,
    }));
  }

  async home(query: Record<string, unknown>, userId: number | null) {
    const ctx = await this.context(query, userId);
    const { sections, available } = await this.compose(ctx);
    const [first, shortcuts, nextMission] = await Promise.all([
      this.present(sections.slice(0, PRIORITY), userId),
      userId ? this.shortcuts(userId, ctx.now) : null,
      userId ? this.nextMission(userId, ctx.now) : null,
    ]);
    return {
      sections: first,
      pending: sections.slice(PRIORITY).map((s) => s.key),
      personalized:
        !!ctx.profile &&
        ctx.prefs?.personalization !== false &&
        !ctx.profile.isNew,
      location: {
        label: ctx.location?.label ?? null,
        source: ctx.location?.source ?? null,
      },
      shortcuts,
      nextMission,
      availableSections: available,
    };
  }

  async sections(
    rawKeys: string,
    query: Record<string, unknown>,
    userId: number | null,
  ) {
    const keys = String(rawKeys ?? '')
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean)
      .slice(0, 30);
    const ctx = await this.context(query, userId);
    const { sections } = await this.compose(ctx);
    return {
      sections: await this.present(
        sections.filter((s) => keys.includes(s.key)),
        userId,
      ),
    };
  }

  /** Raccourcis selon les capacités réelles (6.2) : compteurs groupés, aucune donnée de tiers. */
  async shortcuts(userId: number, now: Date) {
    const managed = {
      OR: [
        {
          organization: ResourceAccessService.managedOrganizationsWhere(userId),
        },
        ResourceAccessService.delegatedEventsWhere(userId),
      ],
    };
    const liveSlot = {
      status: { not: task_slot_status.cancelled },
      end: { gt: now },
    };
    const toDecide = {
      state: user_apply_task_state.in_progress,
      slot: { ...liveSlot, task: { event: managed } },
    };
    const toRecord = {
      status: assignment_status.active,
      slot: {
        end: { lte: now, gt: new Date(now.getTime() - 14 * 86_400_000) },
        task: { event: managed },
      },
    };
    const [
      managedEvents,
      managedToDecide,
      myApplications,
      offers,
      reconfirmations,
      attendanceToRecord,
      reviewsToDo,
      canCreateEvent,
    ] = await Promise.all([
      this.prisma.event.count({
        where: {
          ...managed,
          status: { in: ['draft', 'published', 'in_progress'] },
        },
      }),
      this.prisma.user_apply_task.count({ where: toDecide }),
      this.prisma.user_apply_task.count({
        where: {
          user_id: userId,
          state: {
            in: [
              user_apply_task_state.in_progress,
              user_apply_task_state.waitlisted,
            ],
          },
        },
      }),
      this.prisma.waitlist_offer.count({
        where: {
          status: waitlist_offer_status.pending,
          expires_at: { gt: now },
          application: { user_id: userId },
        },
      }),
      this.prisma.assignment_reconfirmation.count({
        where: { user_id: userId, status: reconfirmation_status.pending },
      }),
      this.prisma.task_assign.count({ where: toRecord }),
      this.reviews.volunteerToDoCount(userId, now),
      this.prisma.organization.count({
        where: {
          ...ResourceAccessService.managedOrganizationsWhere(userId),
          status: 'active',
        },
      }),
    ]);
    // Tout concerne un seul événement : le raccourci mène directement à sa page de gestion
    const [decideEventId, attendanceEventId] = await Promise.all([
      managedToDecide
        ? this.singleEvent(
            this.prisma.user_apply_task.findMany({
              where: toDecide,
              select: { task_id: true },
              distinct: ['task_id'],
              take: 50,
            }),
          )
        : null,
      attendanceToRecord
        ? this.singleEvent(
            this.prisma.task_assign.findMany({
              where: toRecord,
              select: { task_id: true },
              distinct: ['task_id'],
              take: 50,
            }),
          )
        : null,
    ]);
    return {
      managedToDecide,
      decideEventId,
      attendanceEventId,
      managedEvents,
      myApplications,
      offers,
      reconfirmations,
      attendanceToRecord,
      reviewsToDo,
      canCreateEvent: canCreateEvent > 0,
    };
  }

  /** Identifiant de l'événement si toutes les tâches données en relèvent, sinon null. */
  private async singleEvent(groups: Promise<{ task_id: number }[]>) {
    const taskIds = (await groups).map((g) => g.task_id);
    if (taskIds.length === 0 || taskIds.length >= 50) return null;
    const events = await this.prisma.task.findMany({
      where: { id: { in: taskIds } },
      select: { event_id: true },
      distinct: ['event_id'],
      take: 2,
    });
    return events.length === 1 ? events[0].event_id : null;
  }

  async nextMission(userId: number, now: Date) {
    const a = await this.prisma.task_assign.findFirst({
      where: {
        user_id: userId,
        status: {
          in: [
            assignment_status.active,
            assignment_status.change_pending,
            assignment_status.cancellation_requested,
          ],
        },
        slot: {
          start: { gt: now },
          status: { not: task_slot_status.cancelled },
        },
      },
      orderBy: { slot: { start: 'asc' } },
      select: {
        slot: {
          select: {
            id: true,
            start: true,
            end: true,
            task: {
              select: {
                name: true,
                event: { select: { id: true, name: true, timezone: true } },
              },
            },
          },
        },
      },
    });
    if (!a?.slot) return null;
    return {
      slotId: a.slot.id,
      taskName: a.slot.task.name,
      eventId: a.slot.task.event.id,
      eventName: a.slot.task.event.name ?? '',
      start: a.slot.start,
      end: a.slot.end,
      timezone: a.slot.task.event.timezone,
    };
  }
}
