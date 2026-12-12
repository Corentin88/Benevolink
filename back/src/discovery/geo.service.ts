import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import {
  geoProvider,
  ProviderUnavailableError,
  type GeoHit,
} from 'src/utils/serviceGeoLoc/geo-provider';
import { isValidLatLng, roundCoord } from './geo';

/**
 * Autocomplétion des lieux et position → commune (6.5). Le navigateur n'appelle jamais le
 * fournisseur directement : cache, quotas et confidentialité restent maîtrisés ici. Les positions
 * renvoyées sont arrondies (≈ 100 m pour une commune, jamais l'adresse exacte de l'utilisateur) ;
 * aucune position n'est journalisée ni enregistrée. Fournisseur indisponible : communes déjà
 * connues de la base (`degraded: true`), la recherche par liste reste utilisable.
 */
@Injectable()
export class GeoService {
  constructor(private readonly prisma: PrismaService) {}

  async search(
    rawQ: string,
  ): Promise<{ results: GeoHit[]; degraded: boolean }> {
    const q = (rawQ ?? '').trim().slice(0, 120);
    if (q.length < 3) return { results: [], degraded: false };
    try {
      const hits = await geoProvider.search(
        q,
        /^\d/.test(q) ? {} : { type: 'municipality' },
      );
      return { results: hits.map(round), degraded: false };
    } catch (error) {
      if (!(error instanceof ProviderUnavailableError)) throw error;
      return { results: await this.localCities(q), degraded: true };
    }
  }

  async reverse(rawLat: unknown, rawLng: unknown): Promise<GeoHit | null> {
    const lat = Number(rawLat);
    const lng = Number(rawLng);
    if (!isValidLatLng(lat, lng))
      throw new BadRequestException('Coordonnées invalides');
    try {
      const [hit] = await geoProvider.reverse(lat, lng);
      if (hit)
        return {
          ...round(hit),
          label: hit.city ? `${hit.city} (${hit.postcode})` : hit.label,
        };
    } catch (error) {
      if (!(error instanceof ProviderUnavailableError)) throw error;
    }
    // Repli : position arrondie seule, sans libellé de commune
    return {
      label: 'Position actuelle',
      city: '',
      postcode: '',
      lat: roundCoord(lat),
      lng: roundCoord(lng),
    };
  }

  /** Communes déjà connues (adresses enregistrées) : mode dégradé sans fournisseur. */
  private async localCities(q: string): Promise<GeoHit[]> {
    const digits = /^\d+$/.test(q);
    const rows = await this.prisma.address.groupBy({
      by: ['city', 'postal_code'],
      where: {
        latitude: { not: null },
        ...(digits
          ? { postal_code: { startsWith: q } }
          : { city: { startsWith: q } }),
      },
      _avg: { latitude: true, longitude: true },
      orderBy: { city: 'asc' },
      take: 5,
    });
    return rows
      .filter((r) => r._avg.latitude !== null && r._avg.longitude !== null)
      .map((r) => ({
        label: `${r.city} (${r.postal_code})`,
        city: r.city,
        postcode: r.postal_code,
        lat: roundCoord(r._avg.latitude!, 3),
        lng: roundCoord(r._avg.longitude!, 3),
      }));
  }
}

const round = (h: GeoHit): GeoHit => ({
  ...h,
  lat: roundCoord(h.lat, 3),
  lng: roundCoord(h.lng, 3),
});
