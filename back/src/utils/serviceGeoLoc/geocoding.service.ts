import { Injectable } from '@nestjs/common';

/** Champs utilisés d'un résultat de l'API Nominatim (coordonnées renvoyées sous forme de chaînes). */
interface NominatimResult {
  lat: string;
  lon: string;
}

@Injectable()
export class GeocodingService {
  async geocodeAddress(address: {
    num?: string;
    street?: string;
    postal_code: string;
    city: string;
    country: string;
  }) {
    const { num, street, postal_code, city, country } = address;

    const parts = [num, street, postal_code, city, country].filter(Boolean); // enlève undefined / null / ""

    const fullAddress = parts.join(', ');
    const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(fullAddress)}`;

    const response = await fetch(url, {
      headers: { 'User-Agent': 'benevolink-app' },
    });
    const data = (await response.json()) as NominatimResult[];

    if (!data.length) throw new Error('Adresse introuvable');

    return {
      latitude: parseFloat(data[0].lat),
      longitude: parseFloat(data[0].lon),
    };
  }
}
