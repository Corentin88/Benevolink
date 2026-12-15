import { Injectable } from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import type { Prisma } from 'prisma/generated/prisma/client';
import {
  organization_status,
  task_slot_status,
  waitlist_offer_status,
} from 'prisma/generated/prisma/enums';
import { LISTED_EVENT_STATUSES } from 'src/event/event-rules';
import { SEAT_HOLDING } from 'src/task/task-view';
import { freeSeats } from 'src/application/application-rules';
import { normalizeText } from './discovery-rules';
import type {
  Candidate,
  CandidateTask,
  Place,
  TokenVariants,
} from './discovery-engine';
import type { BBox } from './geo';
import { readPractical } from './practical-info';
import type { Criteria } from './search-criteria';

/**
 * Visibilité publique de la découverte (6.1) : événements publiés ou en cours d'associations
 * actives (les événements sans association, création admin, restent visibles comme ailleurs).
 * Brouillons, terminés, annulés et associations suspendues / archivées exclus.
 */
export const DISCOVERABLE: Prisma.eventWhereInput = {
  status: { in: LISTED_EVENT_STATUSES },
  AND: [
    {
      OR: [
        { organization_id: null },
        { organization: { status: organization_status.active } },
      ],
    },
  ],
};

export interface LoadOptions {
  /** Restreint aux événements donnés (aperçu, favoris, similaires) */
  ids?: number[];
  /** Présélection SQL selon les critères (sinon tous les événements découvrables) */
  criteria?: Criteria;
  tokens?: TokenVariants[];
  /** Lire les descriptions (pertinence textuelle) */
  withText?: boolean;
}

const coordsIn = (b: BBox): Prisma.addressWhereInput => ({
  latitude: { gte: b.minLat, lte: b.maxLat },
  longitude: { gte: b.minLng, lte: b.maxLng },
});

/**
 * Chargement des candidats (lot 8). Service géographique isolé : la zone est présélectionnée en
 * SQL par un RECTANGLE sur `address(latitude, longitude)` (index existant), la distance
 * sphérique exacte étant calculée ensuite par le moteur. Requêtes paramétrées (Prisma) ;
 * places libres en 2 agrégats groupés (jamais une requête par créneau).
 */
@Injectable()
export class CandidateLoader {
  private categoryLabels: { at: number; map: Map<string, string> } | null =
    null;

  constructor(private readonly prisma: PrismaService) {}

  /** Libellés des catégories (cache 5 min : référentiel public). */
  async labels(): Promise<Map<string, string>> {
    if (this.categoryLabels && Date.now() - this.categoryLabels.at < 300_000)
      return this.categoryLabels.map;
    const rows = await this.prisma.skill_category.findMany({
      select: { name: true, label: true },
    });
    const map = new Map(rows.map((r) => [r.name, r.label ?? r.name]));
    this.categoryLabels = { at: Date.now(), map };
    return map;
  }

  invalidateLabels() {
    this.categoryLabels = null;
  }

  private all: { at: number; value: Promise<Candidate[]> } | null = null;

  /**
   * Tous les candidats découvrables, mis en cache 60 s (données publiques uniquement : aucune
   * donnée de compte ni position d'utilisateur). Sert à l'accueil et aux événements similaires ;
   * la recherche, les favoris et les alertes lisent toujours la base.
   */
  loadAllCached(): Promise<Candidate[]> {
    if (this.all && Date.now() - this.all.at < 60_000) return this.all.value;
    const value = this.load({}, new Date());
    this.all = { at: Date.now(), value };
    value.catch(() => (this.all = null));
    return value;
  }

  invalidateAll() {
    this.all = null;
  }

  where(options: LoadOptions): Prisma.eventWhereInput {
    const and: Prisma.eventWhereInput[] = [DISCOVERABLE];
    if (options.ids) and.push({ id: { in: options.ids } });
    const c = options.criteria;
    if (c) {
      if (c.types.length)
        and.push({ event_domain: { some: { domain_name: { in: c.types } } } });
      if (c.domains.length)
        and.push({
          organization: {
            domain_organization: { some: { domain_name: { in: c.domains } } },
          },
        });
      if (c.organizations.length)
        and.push({ organization_id: { in: c.organizations } });
      if (c.area)
        and.push({
          OR: [
            { address: coordsIn(c.area) },
            { task: { some: { address: coordsIn(c.area) } } },
            // non localisables : chargés pour être décomptés (`unlocated`), jamais affichés
            { address: { latitude: null } },
          ],
        });
      if (c.range)
        and.push({
          OR: [
            { start: { lt: c.range.to }, end: { gt: c.range.from } },
            {
              task: {
                some: {
                  slots: {
                    some: {
                      status: { not: task_slot_status.cancelled },
                      start: { lt: c.range.to },
                      end: { gt: c.range.from },
                    },
                  },
                },
              },
            },
          ],
        });
      if (c.categories.length)
        and.push({
          task: {
            some: {
              task_skill_category: {
                some: { skill_CATEGORY_NAME: { in: c.categories } },
              },
            },
          },
        });
      // Critères de créneau réductibles en SQL (le moteur revérifie le MÊME créneau ensuite)
      if (c.phase.length)
        and.push({ task: { some: { type: { in: c.phase } } } });
      if (c.availability !== 'all' || c.urgency.length)
        and.push({
          task: {
            some: {
              slots: {
                some: {
                  status: task_slot_status.open,
                  start: { gt: new Date() },
                },
              },
            },
          },
        });
      if (c.skills.length)
        and.push({
          task: {
            some: { task_skill: { some: { skill_name: { in: c.skills } } } },
          },
        });
    }
    for (const variants of options.tokens ?? []) {
      const or: Prisma.eventWhereInput[] = [];
      for (const { word } of variants) {
        or.push(
          { name: { contains: word } },
          { description: { contains: word } },
          { organization: { name: { contains: word } } },
          {
            organization: {
              domain_organization: {
                some: { domain_name: { contains: word } },
              },
            },
          },
          { event_domain: { some: { domain_name: { contains: word } } } },
          {
            task: {
              some: {
                OR: [
                  { name: { contains: word } },
                  { description: { contains: word } },
                  { task_skill: { some: { skill_name: { contains: word } } } },
                  {
                    task_skill_category: {
                      some: {
                        skill_category: {
                          OR: [
                            { name: { contains: word } },
                            { label: { contains: word } },
                          ],
                        },
                      },
                    },
                  },
                ],
              },
            },
          },
        );
      }
      and.push({ OR: or });
    }
    return { AND: and };
  }

  async load(
    options: LoadOptions = {},
    now = new Date(),
  ): Promise<Candidate[]> {
    const withText = options.withText ?? !!options.tokens?.length;
    const place = {
      select: { id: true, city: true, latitude: true, longitude: true },
    };
    const rows = await this.prisma.event.findMany({
      where: this.where(options),
      select: {
        id: true,
        name: true,
        demo_key: true,
        description: withText,
        status: true,
        start: true,
        end: true,
        timezone: true,
        published_at: true,
        practical_info: true,
        organization: {
          select: {
            id: true,
            name: true,
            domain_organization: { select: { domain_name: true } },
          },
        },
        address: place,
        event_domain: { select: { domain_name: true } },
        task: {
          select: {
            id: true,
            name: true,
            description: withText,
            type: true,
            practical_info: true,
            address: place,
            task_skill: { select: { skill_name: true } },
            task_skill_category: { select: { skill_CATEGORY_NAME: true } },
            slots: {
              where: {
                status: { not: task_slot_status.cancelled },
                start: { gt: now },
              },
              select: {
                id: true,
                start: true,
                end: true,
                capacity: true,
                status: true,
              },
            },
          },
        },
      },
      orderBy: [{ start: 'asc' }, { id: 'asc' }],
    });

    const slotIds = rows.flatMap((e) =>
      e.task.flatMap((t) => t.slots.map((s) => s.id)),
    );
    const seats = await this.seats(slotIds);
    const labels = await this.labels();

    const toPlace = (
      a: {
        id: number;
        city: string;
        latitude: number | null;
        longitude: number | null;
      } | null,
    ): Place | null =>
      a && a.latitude !== null && a.longitude !== null
        ? { lat: a.latitude, lng: a.longitude, city: a.city, addressId: a.id }
        : null;

    return rows.map((e) => {
      const eventPlace = toPlace(e.address);
      const tasks: CandidateTask[] = e.task.map((t) => {
        const categories = t.task_skill_category.map(
          (c) => c.skill_CATEGORY_NAME,
        );
        const skills = t.task_skill.map((s) => s.skill_name);
        const specific = toPlace(t.address);
        return {
          id: t.id,
          name: t.name,
          description: (t as { description?: string }).description ?? '',
          phase: t.type,
          categories,
          skills,
          practical: readPractical(t.practical_info),
          place: specific,
          slots: t.slots.map((s) => {
            const held = seats.held.get(s.id) ?? 0;
            const offered = seats.offered.get(s.id) ?? 0;
            return {
              id: s.id,
              start: s.start,
              end: s.end,
              capacity: s.capacity,
              open: s.status === task_slot_status.open,
              free: freeSeats(s.capacity, held, offered),
            };
          }),
          nameN: normalizeText(t.name),
          descN: normalizeText(
            (t as { description?: string }).description ?? '',
          ),
          categoriesN: normalizeText(
            categories.map((c) => `${c} ${labels.get(c) ?? ''}`).join(' '),
          ),
          skillsN: normalizeText(skills.join(' ')),
        };
      });
      const types = e.event_domain.map((d) => d.domain_name);
      const orgDomains =
        e.organization?.domain_organization.map((d) => d.domain_name) ?? [];
      return {
        id: e.id,
        name: e.name ?? '',
        demo: !!e.demo_key,
        status: e.status,
        start: e.start,
        end: e.end,
        timezone: e.timezone,
        publishedAt: e.published_at,
        organization: e.organization
          ? { id: e.organization.id, name: e.organization.name }
          : null,
        orgDomains,
        types,
        practical: readPractical(e.practical_info),
        place: eventPlace,
        tasks,
        nameN: normalizeText(e.name ?? ''),
        descN: normalizeText(
          (e as { description?: string | null }).description ?? '',
        ),
        orgN: normalizeText(e.organization?.name ?? ''),
        typesN: normalizeText([...types, ...orgDomains].join(' ')),
      };
    });
  }

  /** Places occupées et propositions ouvertes par créneau, en 2 requêtes groupées. */
  async seats(slotIds: number[]) {
    const held = new Map<number, number>();
    const offered = new Map<number, number>();
    if (!slotIds.length) return { held, offered };
    for (let i = 0; i < slotIds.length; i += 5000) {
      const chunk = slotIds.slice(i, i + 5000);
      const [h, o] = await Promise.all([
        this.prisma.task_assign.groupBy({
          by: ['slot_id'],
          where: { slot_id: { in: chunk }, ...SEAT_HOLDING },
          _count: { _all: true },
        }),
        this.prisma.waitlist_offer.groupBy({
          by: ['slot_id'],
          where: {
            slot_id: { in: chunk },
            status: waitlist_offer_status.pending,
          },
          _count: { _all: true },
        }),
      ]);
      for (const r of h)
        if (r.slot_id !== null) held.set(r.slot_id, r._count._all);
      for (const r of o) offered.set(r.slot_id, r._count._all);
    }
    return { held, offered };
  }
}
