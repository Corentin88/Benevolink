import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import { normalizeText } from './discovery-rules';
import { isValidLatLng, roundCoord } from './geo';
import {
  PersonalProfileService,
  toDiscoveryPrefs,
  type DiscoveryPrefs,
} from './personal-profile.service';

export const MAX_PLACES = 5;
export const HISTORY_SIZE = 10;
export const HISTORY_DAYS = 90;
export const HOME_SECTION_KEY =
  /^[a-z][a-z-]{1,30}(:[\p{L}\p{N} '’-]{1,100})?$/u;

const conflict = (message: string, code: string) =>
  new ConflictException({ statusCode: 409, error: 'Conflict', message, code });

export interface PlaceInput {
  name?: string;
  label?: string;
  lat?: number;
  lng?: number;
  radiusKm?: number;
  isPrimary?: boolean;
}

const placeView = (p: {
  id: number;
  name: string;
  label: string;
  latitude: number;
  longitude: number;
  radius_km: number;
  is_primary: boolean;
}) => ({
  id: p.id,
  name: p.name,
  label: p.label,
  // FLOAT MariaDB : valeur relue ré-arrondie (2 décimales enregistrées)
  lat: roundCoord(p.latitude),
  lng: roundCoord(p.longitude),
  radiusKm: p.radius_km,
  isPrimary: p.is_primary,
});

/**
 * Données privées de découverte du compte (6.5, 6.11, 6.14) : lieux préférés, préférences,
 * historique de recherche. Jamais exposées à un organisateur. Positions ARRONDIES à 2 décimales
 * (≈ 1 km) avant écriture : aucune coordonnée GPS exacte n'est enregistrée.
 */
@Injectable()
export class MeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly profiles: PersonalProfileService,
  ) {}

  // ── Lieux ──

  async places(userId: number) {
    const rows = await this.prisma.user_place.findMany({
      where: { user_id: userId },
      orderBy: [{ is_primary: 'desc' }, { id: 'asc' }],
    });
    return rows.map(placeView);
  }

  private validPlace(input: PlaceInput, partial: boolean) {
    const data: Record<string, unknown> = {};
    if (input.name !== undefined || !partial) {
      const name = String(input.name ?? '').trim();
      if (!name || name.length > 60)
        throw new BadRequestException('Nom du lieu : 1 à 60 caractères');
      data.name = name;
    }
    if (input.label !== undefined || !partial) {
      const label = String(input.label ?? '').trim();
      if (!label || label.length > 120)
        throw new BadRequestException('Commune : 1 à 120 caractères');
      data.label = label;
    }
    if (input.lat !== undefined || input.lng !== undefined || !partial) {
      if (!isValidLatLng(input.lat, input.lng))
        throw new BadRequestException('Position invalide');
      data.latitude = roundCoord(input.lat!);
      data.longitude = roundCoord(input.lng!);
    }
    if (input.radiusKm !== undefined) {
      if (
        !Number.isInteger(input.radiusKm) ||
        input.radiusKm < 1 ||
        input.radiusKm > 200
      )
        throw new BadRequestException('Rayon invalide (1 à 200 km)');
      data.radius_km = input.radiusKm;
    }
    return data;
  }

  /** 5 lieux au plus, sous verrou du compte (deux ajouts simultanés ne dépassent jamais). */
  async createPlace(userId: number, input: PlaceInput) {
    const data = this.validPlace(input, false);
    const created = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM \`user\` WHERE id = ${userId} FOR UPDATE`;
      const count = await tx.user_place.count({ where: { user_id: userId } });
      if (count >= MAX_PLACES)
        throw conflict(`${MAX_PLACES} lieux au maximum.`, 'PLACE_LIMIT');
      const primary = input.isPrimary === true || count === 0;
      if (primary)
        await tx.user_place.updateMany({
          where: { user_id: userId },
          data: { is_primary: false },
        });
      return tx.user_place.create({
        data: {
          user_id: userId,
          ...(data as {
            name: string;
            label: string;
            latitude: number;
            longitude: number;
          }),
          is_primary: primary,
        },
      });
    });
    this.profiles.invalidate(userId);
    return placeView(created);
  }

  async updatePlace(userId: number, id: number, input: PlaceInput) {
    const data = this.validPlace(input, true);
    const updated = await this.prisma.$transaction(async (tx) => {
      const place = await tx.user_place.findFirst({
        where: { id, user_id: userId },
      });
      if (!place) throw new NotFoundException('Lieu introuvable');
      if (input.isPrimary === true)
        await tx.user_place.updateMany({
          where: { user_id: userId },
          data: { is_primary: false },
        });
      return tx.user_place.update({
        where: { id },
        data: {
          ...data,
          ...(input.isPrimary === true ? { is_primary: true } : {}),
        },
      });
    });
    this.profiles.invalidate(userId);
    return placeView(updated);
  }

  async deletePlace(userId: number, id: number) {
    await this.prisma.$transaction(async (tx) => {
      const place = await tx.user_place.findFirst({
        where: { id, user_id: userId },
      });
      if (!place) throw new NotFoundException('Lieu introuvable');
      await tx.user_place.delete({ where: { id } });
      if (place.is_primary) {
        const next = await tx.user_place.findFirst({
          where: { user_id: userId },
          orderBy: { id: 'asc' },
        });
        if (next)
          await tx.user_place.update({
            where: { id: next.id },
            data: { is_primary: true },
          });
      }
    });
    this.profiles.invalidate(userId);
  }

  // ── Préférences ──

  preferences(userId: number) {
    return this.profiles.prefs(userId);
  }

  async updatePreferences(userId: number, input: Partial<DiscoveryPrefs>) {
    const data: Record<string, unknown> = {};
    for (const key of [
      'personalization',
      'searchHistory',
      'rememberFilters',
    ] as const)
      if (input[key] !== undefined) {
        if (typeof input[key] !== 'boolean')
          throw new BadRequestException(`${key} invalide`);
        data[
          key === 'searchHistory'
            ? 'search_history'
            : key === 'rememberFilters'
              ? 'remember_filters'
              : key
        ] = input[key];
      }
    if (input.homeSections !== undefined) {
      if (input.homeSections === null) data.home_sections = null;
      else {
        if (
          !Array.isArray(input.homeSections) ||
          input.homeSections.length > 30 ||
          input.homeSections.some(
            (s) => typeof s !== 'string' || !HOME_SECTION_KEY.test(s),
          )
        )
          throw new BadRequestException('Sections invalides');
        data.home_sections = [...new Set(input.homeSections)];
      }
    }
    if (input.preferredCategories !== undefined) {
      const names = [
        ...new Set(
          (input.preferredCategories ?? []).map((n) => String(n).trim()),
        ),
      ];
      if (names.length > 20)
        throw new BadRequestException('20 catégories au plus');
      const known = await this.prisma.skill_category.count({
        where: { name: { in: names } },
      });
      if (known !== names.length)
        throw new BadRequestException('Catégorie inconnue');
      data.preferred_categories = names;
    }
    const row = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.discovery_preference.upsert({
        where: { user_id: userId },
        create: { user_id: userId, ...data },
        update: data,
      });
      // Historique désactivé : effacé immédiatement (6.14)
      if (data.search_history === false)
        await tx.search_history.deleteMany({ where: { user_id: userId } });
      return saved;
    });
    this.profiles.invalidate(userId);
    return toDiscoveryPrefs(row);
  }

  // ── Historique des recherches (10, 90 jours) ──

  async history(userId: number) {
    const since = new Date(Date.now() - HISTORY_DAYS * 86_400_000);
    const rows = await this.prisma.search_history.findMany({
      where: { user_id: userId, created_at: { gte: since } },
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: HISTORY_SIZE,
      select: { id: true, query: true, created_at: true },
    });
    return rows.map((r) => ({
      id: r.id,
      query: r.query,
      createdAt: r.created_at,
    }));
  }

  /** Ajout dédupliqué (casse, accents) ; ignoré si l'historique est désactivé. Garde les 10 derniers. */
  async addHistory(userId: number, rawQuery: string) {
    const query = String(rawQuery ?? '')
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 120);
    const key = normalizeText(query).slice(0, 120);
    if (!key) return { saved: false };
    const prefs = await this.profiles.prefs(userId);
    if (!prefs.searchHistory) return { saved: false };
    await this.prisma.$transaction(async (tx) => {
      await tx.search_history.upsert({
        where: { user_id_query_key: { user_id: userId, query_key: key } },
        create: { user_id: userId, query, query_key: key },
        update: { query, created_at: new Date() },
      });
      const keep = await tx.search_history.findMany({
        where: { user_id: userId },
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        take: HISTORY_SIZE,
        select: { id: true },
      });
      await tx.search_history.deleteMany({
        where: { user_id: userId, id: { notIn: keep.map((k) => k.id) } },
      });
    });
    return { saved: true };
  }

  async deleteHistory(userId: number, id?: number) {
    await this.prisma.search_history.deleteMany({
      where: { user_id: userId, ...(id ? { id } : {}) },
    });
  }

  /** Purge des entrées de plus de 90 jours (traitement périodique). */
  purgeHistory(now = new Date()) {
    return this.prisma.search_history.deleteMany({
      where: {
        created_at: { lt: new Date(now.getTime() - HISTORY_DAYS * 86_400_000) },
      },
    });
  }
}
