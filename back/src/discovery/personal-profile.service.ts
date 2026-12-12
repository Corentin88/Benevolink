import { Injectable } from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import { assignment_status } from 'prisma/generated/prisma/enums';
import { ACTIVE_APPLICATION_STATES } from 'src/task/task-view';
import { tokenize } from './discovery-rules';
import type { PersonalProfile } from './recommendation';

/** Durée maximale de mise en cache d'un profil de recommandation (6.13 / 6.14 : 15 min). */
export const PROFILE_TTL_MS = 15 * 60_000;

export interface DiscoveryPrefs {
  personalization: boolean;
  searchHistory: boolean;
  rememberFilters: boolean;
  homeSections: string[] | null;
  preferredCategories: string[];
}

export const DEFAULT_DISCOVERY_PREFS: DiscoveryPrefs = {
  personalization: true,
  searchHistory: true,
  rememberFilters: true,
  homeSections: null,
  preferredCategories: [],
};

const strings = (raw: unknown): string[] =>
  Array.isArray(raw)
    ? raw.filter((v): v is string => typeof v === 'string')
    : [];

export function toDiscoveryPrefs(
  row: {
    personalization: boolean;
    search_history: boolean;
    remember_filters: boolean;
    home_sections: unknown;
    preferred_categories: unknown;
  } | null,
): DiscoveryPrefs {
  if (!row) return { ...DEFAULT_DISCOVERY_PREFS };
  return {
    personalization: row.personalization,
    searchHistory: row.search_history,
    rememberFilters: row.remember_filters,
    homeSections: Array.isArray(row.home_sections)
      ? strings(row.home_sections)
      : null,
    preferredCategories: strings(row.preferred_categories),
  };
}

/**
 * Profil de recommandation d'un compte (6.13), construit en une série de requêtes groupées et
 * gardé en mémoire 15 min au plus (jamais persisté, jamais partagé entre comptes). Invalidé à
 * chaque modification des favoris, suivis, lieux, préférences ou recherches du compte. Aucune
 * donnée de karma ni d'évaluation n'y entre.
 */
@Injectable()
export class PersonalProfileService {
  private readonly cache = new Map<
    number,
    { at: number; profile: PersonalProfile; prefs: DiscoveryPrefs }
  >();

  constructor(private readonly prisma: PrismaService) {}

  invalidate(userId: number) {
    this.cache.delete(userId);
  }

  async prefs(userId: number): Promise<DiscoveryPrefs> {
    const row = await this.prisma.discovery_preference.findUnique({
      where: { user_id: userId },
    });
    return toDiscoveryPrefs(row);
  }

  async get(
    userId: number,
  ): Promise<{ profile: PersonalProfile; prefs: DiscoveryPrefs }> {
    const hit = this.cache.get(userId);
    if (hit && Date.now() - hit.at < PROFILE_TTL_MS) return hit;
    const built = await this.build(userId);
    if (this.cache.size > 5000) this.cache.clear();
    this.cache.set(userId, { at: Date.now(), ...built });
    return built;
  }

  private async build(userId: number) {
    const eventRef = {
      select: {
        organization_id: true,
        event_domain: { select: { domain_name: true } },
      },
    };
    const [
      prefRow,
      domains,
      place,
      follows,
      skills,
      favEvents,
      favSlots,
      past,
      saved,
      assignments,
      applications,
    ] = await Promise.all([
      this.prisma.discovery_preference.findUnique({
        where: { user_id: userId },
      }),
      this.prisma.user_domain.findMany({
        where: { user_id: userId },
        select: { domain_name: true },
      }),
      this.prisma.user_place.findFirst({
        where: { user_id: userId },
        orderBy: [{ is_primary: 'desc' }, { id: 'asc' }],
        select: { latitude: true, longitude: true, radius_km: true },
      }),
      this.prisma.organization_follow.findMany({
        where: { user_id: userId },
        select: { organization_id: true },
      }),
      this.prisma.user_skill.findMany({
        where: { user_id: userId },
        select: { skill_name: true },
      }),
      this.prisma.favorite_event.findMany({
        where: { user_id: userId },
        select: { event_id: true, event: eventRef },
        take: 500,
        orderBy: { created_at: 'desc' },
      }),
      this.prisma.favorite_slot.findMany({
        where: { user_id: userId },
        select: { slot_id: true },
        take: 500,
      }),
      this.prisma.task_assign.findMany({
        where: { user_id: userId, status: assignment_status.completed },
        select: { task: { select: { event: eventRef } } },
        take: 200,
        orderBy: { id: 'desc' },
      }),
      this.prisma.saved_search.findMany({
        where: { user_id: userId },
        select: { criteria: true },
      }),
      this.prisma.task_assign.findMany({
        where: {
          user_id: userId,
          status: { not: assignment_status.cancelled },
        },
        select: { task: { select: { event_id: true } } },
        take: 1000,
        orderBy: { id: 'desc' },
      }),
      this.prisma.user_apply_task.findMany({
        where: { user_id: userId, state: { in: ACTIVE_APPLICATION_STATES } },
        select: { task: { select: { event_id: true } } },
        take: 1000,
      }),
    ]);
    const prefs = toDiscoveryPrefs(prefRow);
    const savedTypes = new Set<string>();
    const savedCategories = new Set<string>();
    const savedWords = new Set<string>();
    for (const s of saved) {
      const c = (s.criteria ?? {}) as Record<string, unknown>;
      const list = (v: unknown) =>
        (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : []).map(
          String,
        );
      list(c.types).forEach((t) => savedTypes.add(t));
      list(c.categories).forEach((t) => savedCategories.add(t));
      if (typeof c.q === 'string')
        tokenize(c.q).forEach((w) => w.length >= 4 && savedWords.add(w));
    }
    const profile: PersonalProfile = {
      userId,
      location: place
        ? {
            lat: place.latitude,
            lng: place.longitude,
            radiusKm: place.radius_km,
          }
        : null,
      preferredTypes: new Set(domains.map((d) => d.domain_name)),
      preferredCategories: new Set(prefs.preferredCategories),
      followedOrgs: new Set(follows.map((f) => f.organization_id)),
      skills: new Set(skills.map((s) => s.skill_name)),
      favoriteEvents: new Set(favEvents.map((f) => f.event_id)),
      favoriteSlots: new Set(favSlots.map((f) => f.slot_id)),
      favoriteTypes: new Set(
        favEvents.flatMap((f) =>
          f.event.event_domain.map((d) => d.domain_name),
        ),
      ),
      favoriteOrgs: new Set(
        favEvents
          .map((f) => f.event.organization_id)
          .filter((v): v is number => v !== null),
      ),
      pastTypes: new Set(
        past.flatMap((p) =>
          p.task.event.event_domain.map((d) => d.domain_name),
        ),
      ),
      pastOrgs: new Set(
        past
          .map((p) => p.task.event.organization_id)
          .filter((v): v is number => v !== null),
      ),
      savedTypes,
      savedCategories,
      savedWords,
      engagedEvents: new Set([
        ...assignments.map((a) => a.task.event_id),
        ...applications.map((a) => a.task.event_id),
      ]),
      isNew: false,
    };
    profile.isNew =
      !domains.length &&
      !prefs.preferredCategories.length &&
      !follows.length &&
      !skills.length &&
      !favEvents.length &&
      !favSlots.length &&
      !past.length &&
      !saved.length;
    return { profile, prefs };
  }
}
