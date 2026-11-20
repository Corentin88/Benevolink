import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import {
  geoProvider,
  nominatimProvider,
  ProviderUnavailableError,
} from './geo-provider';

const FRANCE = /^(france|fr|fra)$/i;

/**
 * Géocodage des adresses d'événements, de missions et d'associations. Lot 8 : IGN Géoplateforme
 * pour les adresses françaises (cache, limitation, coupe-circuit : `geo-provider.ts`) ; Nominatim
 * conservé pour les autres pays. Fournisseur indisponible : coordonnées déjà connues pour la même
 * commune si elles existent, sinon `null` — l'adresse est enregistrée sans coordonnées (événement
 * « non localisable », toujours listé et ouvert aux candidatures), jamais d'échec bloquant.
 */
@Injectable()
export class GeocodingService {
  private readonly logger = new Logger(GeocodingService.name);

  constructor(private readonly prisma?: PrismaService) {}

  async geocodeAddress(address: {
    num?: string;
    street?: string;
    postal_code: string;
    city: string;
    country: string;
  }): Promise<{ latitude: number | null; longitude: number | null }> {
    const { num, street, postal_code, city, country } = address;
    const none = { latitude: null, longitude: null };
    if (FRANCE.test(country.trim())) {
      try {
        const text = [num, street, postal_code, city].filter(Boolean).join(' ');
        const [hit] = await geoProvider.search(text);
        if (hit) return { latitude: hit.lat, longitude: hit.lng };
        return none;
      } catch (error) {
        if (!(error instanceof ProviderUnavailableError)) throw error;
        this.logger.warn(
          `Géocodeur indisponible (${error.code}) : repli local`,
        );
        return (await this.knownCity(postal_code, city)) ?? none;
      }
    }
    // Hors de France : Nominatim (1 req/s, cache, pas d'autocomplétion : geo-provider.ts)
    try {
      const parts = [num, street, postal_code, city, country].filter(Boolean);
      const hit = await nominatimProvider.geocode(parts.join(', '));
      return hit ? { latitude: hit.lat, longitude: hit.lng } : none;
    } catch {
      return (await this.knownCity(postal_code, city)) ?? none;
    }
  }

  /** Coordonnées déjà enregistrées pour la même commune (sans fournisseur). */
  private async knownCity(postalCode: string, city: string) {
    if (!this.prisma) return null;
    const row = await this.prisma.address.findFirst({
      where: { postal_code: postalCode, city, latitude: { not: null } },
      select: { latitude: true, longitude: true },
      orderBy: { id: 'desc' },
    });
    return row ? { latitude: row.latitude, longitude: row.longitude } : null;
  }
}
