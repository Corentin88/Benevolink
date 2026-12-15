import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import {
  event_status,
  organization_status,
  organization_verification,
  task_slot_status,
} from 'prisma/generated/prisma/enums';
import { CandidateLoader, DISCOVERABLE } from './candidate-loader.service';
import { DiscoveryService } from './discovery.service';
import { evaluate, slotViews, type SlotHit } from './discovery-engine';
import { PersonalProfileService } from './personal-profile.service';
import { parseCriteria } from './search-criteria';

const PAGE = 20;

/**
 * Favoris (événements, créneaux) et associations suivies (6.8). Privés, sans limite arbitraire,
 * jamais ajoutés automatiquement ; ajout/retrait idempotents (clé primaire + INSERT IGNORE /
 * deleteMany), donc sans doublon même en concurrence. Ajout réservé à ce qui est visible à cet
 * instant ; un favori historique reste listé avec son statut sans jamais contourner la
 * visibilité (événement redevenu non visible → « indisponible », sans détail). Suivre n'est pas
 * adhérer : aucun droit, aucune priorité d'affectation ; le nombre d'abonnés est calculé, leur
 * identité n'est jamais exposée.
 */
@Injectable()
export class FavoritesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly discovery: DiscoveryService,
    private readonly loader: CandidateLoader,
    private readonly profiles: PersonalProfileService,
  ) {}

  async ids(userId: number) {
    const [events, slots, orgs] = await Promise.all([
      this.prisma.favorite_event.findMany({
        where: { user_id: userId },
        select: { event_id: true },
      }),
      this.prisma.favorite_slot.findMany({
        where: { user_id: userId },
        select: { slot_id: true },
      }),
      this.prisma.organization_follow.findMany({
        where: { user_id: userId },
        select: { organization_id: true },
      }),
    ]);
    return {
      events: events.map((e) => e.event_id),
      slots: slots.map((s) => s.slot_id),
      organizations: orgs.map((o) => o.organization_id),
    };
  }

  async setEvent(userId: number, eventId: number, favorite: boolean) {
    if (favorite) {
      const visible = await this.prisma.event.findFirst({
        where: { id: eventId, ...DISCOVERABLE },
        select: { id: true },
      });
      if (!visible) throw new NotFoundException('Événement introuvable');
      await this.prisma.favorite_event.createMany({
        data: [{ user_id: userId, event_id: eventId }],
        skipDuplicates: true,
      });
    } else
      await this.prisma.favorite_event.deleteMany({
        where: { user_id: userId, event_id: eventId },
      });
    this.profiles.invalidate(userId);
    return { favorite };
  }

  async setSlot(userId: number, slotId: number, favorite: boolean) {
    if (favorite) {
      const slot = await this.prisma.task_slot.findFirst({
        where: {
          id: slotId,
          status: { not: task_slot_status.cancelled },
          end: { gt: new Date() },
          task: { event: DISCOVERABLE },
        },
        select: { id: true, capacity: true },
      });
      if (!slot) throw new NotFoundException('Créneau introuvable');
      const seats = await this.loader.seats([slotId]);
      const free =
        slot.capacity -
        (seats.held.get(slotId) ?? 0) -
        (seats.offered.get(slotId) ?? 0);
      await this.prisma.favorite_slot.createMany({
        data: [
          {
            user_id: userId,
            slot_id: slotId,
            was_full: free <= 0,
            checked_at: new Date(),
          },
        ],
        skipDuplicates: true,
      });
    } else
      await this.prisma.favorite_slot.deleteMany({
        where: { user_id: userId, slot_id: slotId },
      });
    this.profiles.invalidate(userId);
    return { favorite };
  }

  async setFollow(userId: number, organizationId: number, follow: boolean) {
    if (follow) {
      const org = await this.prisma.organization.findFirst({
        where: { id: organizationId, status: organization_status.active },
        select: { id: true },
      });
      if (!org) throw new NotFoundException('Association introuvable');
      await this.prisma.organization_follow.createMany({
        data: [{ user_id: userId, organization_id: organizationId }],
        skipDuplicates: true,
      });
    } else
      await this.prisma.organization_follow.deleteMany({
        where: { user_id: userId, organization_id: organizationId },
      });
    this.profiles.invalidate(userId);
    return {
      following: follow,
      followers: await this.countFollowers(organizationId),
    };
  }

  countFollowers(organizationId: number) {
    return this.prisma.organization_follow.count({
      where: { organization_id: organizationId },
    });
  }

  /** Compteur public (fiche visible) et état du compte connecté. */
  async followers(organizationId: number, userId: number | null) {
    const org = await this.prisma.organization.findFirst({
      where: { id: organizationId, status: organization_status.active },
      select: { id: true },
    });
    if (!org) throw new NotFoundException('Association introuvable');
    const [followers, mine] = await Promise.all([
      this.countFollowers(organizationId),
      userId
        ? this.prisma.organization_follow.findUnique({
            where: {
              user_id_organization_id: {
                user_id: userId,
                organization_id: organizationId,
              },
            },
            select: { user_id: true },
          })
        : null,
    ]);
    return { followers, following: !!mine };
  }

  // ── Page « Mes favoris » ──────────────────────────────────────────────────────────────────

  async list(userId: number, tab: string, scope: string, rawPage: unknown) {
    const page = Math.max(1, Math.floor(Number(rawPage) || 1));
    const history = scope === 'history';
    if (tab === 'organizations')
      return this.followedOrganizations(userId, page);
    if (tab === 'missions') return this.favoriteSlots(userId, history, page);
    return this.favoriteEvents(userId, history, page);
  }

  private async favoriteEvents(userId: number, history: boolean, page: number) {
    const now = new Date();
    const current = { event: DISCOVERABLE };
    const past = {
      event: { status: { in: [event_status.end, event_status.cancelled] } },
    };
    const where = { user_id: userId, ...(history ? past : current) };
    const [total, rows] = await Promise.all([
      this.prisma.favorite_event.count({ where }),
      this.prisma.favorite_event.findMany({
        where,
        orderBy: [{ created_at: 'desc' }, { event_id: 'desc' }],
        skip: (page - 1) * PAGE,
        take: PAGE,
        select: {
          event_id: true,
          event: {
            select: {
              id: true,
              status: true,
              organization: { select: { status: true } },
            },
          },
        },
      }),
    ]);
    const ids = rows.map((r) => r.event_id);
    let items: unknown[];
    if (!history) {
      const candidates = await this.loader.load({ ids }, now);
      const byId = new Map(candidates.map((c) => [c.id, c]));
      const hits = ids
        .map((id) => byId.get(id))
        .filter((c) => !!c)
        .map((c) => this.discovery.wholeEvent(c, now));
      items = await this.discovery.present(hits, userId);
    } else {
      // Historique : statut visible ; association redevenue non active → « indisponible »
      const visibleIds = rows
        .filter(
          (r) =>
            !r.event.organization ||
            r.event.organization.status === organization_status.active,
        )
        .map((r) => r.event_id);
      const details = await this.prisma.event.findMany({
        where: { id: { in: visibleIds } },
        select: {
          id: true,
          name: true,
          demo_key: true,
          status: true,
          start: true,
          end: true,
          timezone: true,
          organization: { select: { id: true, name: true } },
          address: { select: { city: true } },
          event_domain: { select: { domain_name: true } },
        },
      });
      const images = await this.discovery.images(visibleIds);
      const byId = new Map(details.map((d) => [d.id, d]));
      items = rows.map((r) => {
        const d = byId.get(r.event_id);
        if (!d)
          return {
            id: r.event_id,
            name: null,
            status: r.event.status,
            unavailable: true,
            favorite: true,
          };
        return {
          id: d.id,
          name: d.name ?? '',
          demo: !!d.demo_key,
          status: d.status,
          start: d.start,
          end: d.end,
          timezone: d.timezone,
          organization: d.organization,
          types: d.event_domain.map((x) => x.domain_name),
          categories: [],
          city: d.address?.city ?? null,
          distanceKm: null,
          located: false,
          freeSeats: 0,
          hasMissions: false,
          full: false,
          waitlist: false,
          urgency: null,
          image: images.get(d.id) ?? null,
          favorite: true,
        };
      });
    }
    return { items, total, page, pages: Math.max(1, Math.ceil(total / PAGE)) };
  }

  private async favoriteSlots(userId: number, history: boolean, page: number) {
    const now = new Date();
    const live = {
      status: { not: task_slot_status.cancelled },
      start: { gt: now },
      task: { event: DISCOVERABLE },
    };
    const where = history
      ? { user_id: userId, NOT: { slot: live } }
      : { user_id: userId, slot: live };
    const [total, rows] = await Promise.all([
      this.prisma.favorite_slot.count({ where }),
      this.prisma.favorite_slot.findMany({
        where,
        orderBy: [{ created_at: 'desc' }, { slot_id: 'desc' }],
        skip: (page - 1) * PAGE,
        take: PAGE,
        select: {
          slot_id: true,
          slot: {
            select: {
              id: true,
              start: true,
              end: true,
              status: true,
              capacity: true,
              task: {
                select: {
                  id: true,
                  name: true,
                  type: true,
                  event: {
                    select: {
                      id: true,
                      name: true,
                      demo_key: true,
                      status: true,
                      timezone: true,
                      organization: {
                        select: { id: true, name: true, status: true },
                      },
                      event_domain: { select: { domain_name: true } },
                    },
                  },
                },
              },
            },
          },
        },
      }),
    ]);
    let items: unknown[];
    if (!history) {
      const eventIds = [...new Set(rows.map((r) => r.slot.task.event.id))];
      const candidates = await this.loader.load({ ids: eventIds }, now);
      const wanted = new Set(rows.map((r) => r.slot_id));
      const all = evaluate(
        candidates,
        parseCriteria({ mode: 'missions' }, now),
        [],
        now,
      ).hits as SlotHit[];
      const bySlot = new Map(
        all
          .filter((h) => wanted.has(h.view.slot.id))
          .map((h) => [h.view.slot.id, h]),
      );
      const hits = rows
        .map((r) => bySlot.get(r.slot_id))
        .filter((h): h is SlotHit => !!h);
      items = await this.discovery.present(hits, userId);
    } else {
      items = rows.map((r) => {
        const e = r.slot.task.event;
        const visible =
          e.status !== event_status.draft &&
          (!e.organization ||
            e.organization.status === organization_status.active);
        if (!visible)
          return {
            slotId: r.slot_id,
            unavailable: true,
            name: null,
            favorite: true,
          };
        return {
          slotId: r.slot.id,
          taskId: r.slot.task.id,
          name: r.slot.task.name,
          description: null,
          phase: r.slot.task.type,
          category: null,
          categories: [],
          start: r.slot.start,
          end: r.slot.end,
          durationMinutes: Math.round(
            (r.slot.end.getTime() - r.slot.start.getTime()) / 60_000,
          ),
          event: {
            id: e.id,
            name: e.name ?? '',
            demo: !!e.demo_key,
            timezone: e.timezone,
            types: e.event_domain.map((d) => d.domain_name),
            organization: e.organization
              ? { id: e.organization.id, name: e.organization.name }
              : null,
            image: null,
          },
          city: null,
          distanceKm: null,
          specificAddress: false,
          capacity: r.slot.capacity,
          freeSeats: 0,
          availability:
            r.slot.status === task_slot_status.cancelled ? 'cancelled' : 'past',
          urgency: null,
          skills: [],
          practical: {},
          favorite: true,
          eventStatus: e.status,
        };
      });
    }
    return { items, total, page, pages: Math.max(1, Math.ceil(total / PAGE)) };
  }

  private async followedOrganizations(userId: number, page: number) {
    const where = { user_id: userId };
    const [total, rows] = await Promise.all([
      this.prisma.organization_follow.count({ where }),
      this.prisma.organization_follow.findMany({
        where,
        orderBy: [{ created_at: 'desc' }, { organization_id: 'desc' }],
        skip: (page - 1) * PAGE,
        take: PAGE,
        select: {
          organization: {
            select: {
              id: true,
              name: true,
              demo_key: true,
              status: true,
              verification: true,
              address: { select: { city: true } },
            },
          },
        },
      }),
    ]);
    const ids = rows.map((r) => r.organization.id);
    type Grouped = {
      organization_id: number | null;
      _count: { _all: number };
    }[];
    const [upcoming, followers]: [Grouped, Grouped] = await Promise.all([
      ids.length
        ? this.prisma.event.groupBy({
            by: ['organization_id'],
            where: { organization_id: { in: ids }, ...DISCOVERABLE },
            _count: { _all: true },
          })
        : [],
      ids.length
        ? this.prisma.organization_follow.groupBy({
            by: ['organization_id'],
            where: { organization_id: { in: ids } },
            _count: { _all: true },
          })
        : [],
    ]);
    const up = new Map(upcoming.map((u) => [u.organization_id, u._count._all]));
    const fol = new Map(
      followers.map((f) => [f.organization_id, f._count._all]),
    );
    const items = rows.map(({ organization: o }) =>
      o.status === organization_status.active
        ? {
            id: o.id,
            name: o.name,
            demo: !!o.demo_key,
            city: o.address?.city ?? null,
            verified: o.verification === organization_verification.verified,
            upcomingEvents: up.get(o.id) ?? 0,
            followers: fol.get(o.id) ?? 0,
          }
        : {
            id: o.id,
            name: o.name,
            city: null,
            verified: false,
            upcomingEvents: 0,
            followers: 0,
            unavailable: true,
          },
    );
    return { items, total, page, pages: Math.max(1, Math.ceil(total / PAGE)) };
  }

  /** Utilisé par l'accueil : favoris à venir du compte (créneaux et événements). */
  async upcomingFavoriteHits(userId: number, now = new Date()) {
    const rows = await this.prisma.favorite_event.findMany({
      where: { user_id: userId, event: DISCOVERABLE },
      select: { event_id: true },
      take: 100,
    });
    const candidates = await this.loader.load(
      { ids: rows.map((r) => r.event_id) },
      now,
    );
    return candidates.map((c) => ({
      ...this.discovery.wholeEvent(c, now),
      slots: slotViews(c, now),
    }));
  }
}
