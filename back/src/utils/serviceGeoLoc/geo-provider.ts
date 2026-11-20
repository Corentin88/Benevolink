/**
 * Client du géocodeur IGN Géoplateforme (lot 8, 6.5 / 6.6) : service public gratuit, sans clé,
 * adresses françaises (https://data.geopf.fr/geocodage). Protections :
 * - cache mémoire (LRU, 24 h) partagé par tous les appels, clés = texte normalisé ou coordonnées
 *   ARRONDIES (jamais une position exacte conservée) ;
 * - limitation de débit locale (seau à jetons, 10 requêtes/s, bien sous le quota public) ;
 * - délai maximal 4 s, coupe-circuit 60 s après 3 échecs consécutifs (mode dégradé immédiat) ;
 * - aucune donnée personnelle transmise : seul le texte saisi ou la position arrondie.
 * `fetchImpl` injectable : les tests simulent le fournisseur (aucun réseau en CI).
 */
export interface GeoHit {
  label: string;
  city: string;
  postcode: string;
  lat: number;
  lng: number;
}

export class ProviderUnavailableError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

type FetchLike = (
  url: string,
  init?: { signal?: AbortSignal; headers?: Record<string, string> },
) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

export const GEO_LIMITS = {
  ttlMs: 24 * 3_600_000,
  maxEntries: 2000,
  ratePerSecond: 10,
  timeoutMs: 4000,
  breakerFailures: 3,
  breakerMs: 60_000,
};

export class GeoProvider {
  private readonly cache = new Map<string, { at: number; value: GeoHit[] }>();
  private tokens = GEO_LIMITS.ratePerSecond;
  private refilledAt = Date.now();
  private failures = 0;
  private openUntil = 0;
  /** Compteurs (diagnostic, tests) */
  readonly stats = { calls: 0, cacheHits: 0, failures: 0, throttled: 0 };

  constructor(
    private readonly fetchImpl: FetchLike = (url, init) => fetch(url, init),
    private readonly baseUrl = process.env.GEOCODER_URL ??
      'https://data.geopf.fr/geocodage',
  ) {}

  reset() {
    this.cache.clear();
    this.failures = 0;
    this.openUntil = 0;
    this.tokens = GEO_LIMITS.ratePerSecond;
  }

  get available() {
    return Date.now() >= this.openUntil;
  }

  private take(): boolean {
    const now = Date.now();
    const elapsed = (now - this.refilledAt) / 1000;
    this.tokens = Math.min(
      GEO_LIMITS.ratePerSecond,
      this.tokens + elapsed * GEO_LIMITS.ratePerSecond,
    );
    this.refilledAt = now;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }

  private cached(key: string): GeoHit[] | null {
    const hit = this.cache.get(key);
    if (!hit) return null;
    if (Date.now() - hit.at > GEO_LIMITS.ttlMs) {
      this.cache.delete(key);
      return null;
    }
    // LRU : remis en fin de file
    this.cache.delete(key);
    this.cache.set(key, hit);
    this.stats.cacheHits++;
    return hit.value;
  }

  private store(key: string, value: GeoHit[]) {
    this.cache.set(key, { at: Date.now(), value });
    while (this.cache.size > GEO_LIMITS.maxEntries)
      this.cache.delete(this.cache.keys().next().value as string);
  }

  private async call(
    path: string,
    params: Record<string, string>,
  ): Promise<GeoHit[]> {
    if (!this.available) throw new ProviderUnavailableError('CIRCUIT_OPEN');
    if (!this.take()) {
      this.stats.throttled++;
      throw new ProviderUnavailableError('RATE_LIMITED');
    }
    this.stats.calls++;
    const url = `${this.baseUrl}/${path}?${new URLSearchParams(params).toString()}`;
    try {
      const res = await this.fetchImpl(url, {
        signal: AbortSignal.timeout(GEO_LIMITS.timeoutMs),
        headers: { Accept: 'application/json', 'User-Agent': 'benevolink' },
      });
      if (res.status === 429) throw new ProviderUnavailableError('QUOTA');
      if (!res.ok) throw new ProviderUnavailableError(`HTTP_${res.status}`);
      const body = (await res.json()) as { features?: unknown[] };
      this.failures = 0;
      return parseFeatures(body.features);
    } catch (error) {
      this.stats.failures++;
      if (++this.failures >= GEO_LIMITS.breakerFailures) {
        this.openUntil = Date.now() + GEO_LIMITS.breakerMs;
        this.failures = 0;
      }
      throw error instanceof ProviderUnavailableError
        ? error
        : new ProviderUnavailableError('NETWORK');
    }
  }

  /** Recherche (communes et adresses), 5 résultats. */
  async search(
    q: string,
    options: { type?: 'municipality' | 'housenumber' | 'street' } = {},
  ) {
    const text = q.trim().replace(/\s+/g, ' ').slice(0, 200);
    const key = `s:${options.type ?? ''}:${text.toLowerCase()}`;
    const hit = this.cached(key);
    if (hit) return hit;
    const params: Record<string, string> = {
      q: text,
      limit: '5',
      index: 'address',
    };
    if (options.type) params.type = options.type;
    const value = await this.call('search', params);
    this.store(key, value);
    return value;
  }

  /** Position → commune (coordonnées arrondies à 3 décimales avant tout envoi ou cache). */
  async reverse(lat: number, lng: number) {
    const rl = Math.round(lat * 1000) / 1000;
    const rg = Math.round(lng * 1000) / 1000;
    const key = `r:${rl}:${rg}`;
    const hit = this.cached(key);
    if (hit) return hit;
    const value = await this.call('reverse', {
      lat: String(rl),
      lon: String(rg),
      limit: '1',
      index: 'address',
    });
    this.store(key, value);
    return value;
  }
}

const txt = (v: unknown) => (typeof v === 'string' ? v : '');

export function parseFeatures(features: unknown): GeoHit[] {
  if (!Array.isArray(features)) return [];
  const out: GeoHit[] = [];
  for (const f of features) {
    const g = (f as { geometry?: { coordinates?: unknown } }).geometry;
    const p = (f as { properties?: Record<string, unknown> }).properties ?? {};
    const coords = Array.isArray(g?.coordinates) ? g.coordinates : null;
    const lng = Number(coords?.[0]);
    const lat = Number(coords?.[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    out.push({
      label: txt(p.label) || txt(p.city),
      city: txt(p.city) || txt(p.name),
      postcode: txt(p.postcode),
      lat,
      lng,
    });
  }
  return out;
}

/** Instance unique du processus (cache et limitation partagés). */
export const geoProvider = new GeoProvider();

/**
 * Nominatim (OpenStreetMap), adresses hors de France uniquement, conformément à sa politique
 * d'utilisation : AUCUNE autocomplétion (appelé seulement à l'enregistrement d'une adresse),
 * 1 requête par seconde au plus pour tout le processus (file sérialisée), résultats mis en cache
 * 24 h, User-Agent identifiant l'application (`NOMINATIM_USER_AGENT`), adresse de contact
 * facultative (`NOMINATIM_EMAIL`), délai 4 s, coupe-circuit après 3 échecs. `fetchImpl` et
 * `baseUrl` injectables pour les tests (aucun réseau en CI).
 */
export class NominatimProvider {
  private readonly cache = new Map<
    string,
    { at: number; value: { lat: number; lng: number } | null }
  >();
  private queue: Promise<unknown> = Promise.resolve();
  private lastCall = 0;
  private failures = 0;
  private openUntil = 0;
  readonly stats = { calls: 0, cacheHits: 0 };
  static readonly MIN_INTERVAL_MS = 1100;

  constructor(
    private readonly fetchImpl: FetchLike = (url, init) => fetch(url, init),
    private readonly baseUrl = process.env.NOMINATIM_URL ??
      'https://nominatim.openstreetmap.org',
    private readonly minIntervalMs = NominatimProvider.MIN_INTERVAL_MS,
  ) {}

  async geocode(text: string): Promise<{ lat: number; lng: number } | null> {
    const key = text.trim().replace(/\s+/g, ' ').toLowerCase().slice(0, 300);
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < GEO_LIMITS.ttlMs) {
      this.stats.cacheHits++;
      return hit.value;
    }
    if (Date.now() < this.openUntil)
      throw new ProviderUnavailableError('CIRCUIT_OPEN');
    // File sérialisée : jamais deux appels simultanés, intervalle minimal entre deux appels
    const run = this.queue.then(async () => {
      const wait = this.lastCall + this.minIntervalMs - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      this.lastCall = Date.now();
      return this.call(key);
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async call(key: string) {
    this.stats.calls++;
    const params = new URLSearchParams({
      format: 'jsonv2',
      limit: '1',
      q: key,
    });
    if (process.env.NOMINATIM_EMAIL)
      params.set('email', process.env.NOMINATIM_EMAIL);
    try {
      const res = await this.fetchImpl(
        `${this.baseUrl}/search?${params.toString()}`,
        {
          signal: AbortSignal.timeout(GEO_LIMITS.timeoutMs),
          headers: {
            Accept: 'application/json',
            'User-Agent':
              process.env.NOMINATIM_USER_AGENT ?? 'benevolink-geocoder/1.0',
          },
        },
      );
      if (res.status === 429) throw new ProviderUnavailableError('QUOTA');
      if (!res.ok) throw new ProviderUnavailableError(`HTTP_${res.status}`);
      const body = (await res.json()) as { lat?: string; lon?: string }[];
      const first = Array.isArray(body) ? body[0] : undefined;
      const lat = Number(first?.lat);
      const lng = Number(first?.lon);
      const value =
        first && Number.isFinite(lat) && Number.isFinite(lng)
          ? { lat, lng }
          : null;
      this.failures = 0;
      this.cache.set(key, { at: Date.now(), value });
      while (this.cache.size > GEO_LIMITS.maxEntries)
        this.cache.delete(this.cache.keys().next().value as string);
      return value;
    } catch (error) {
      if (++this.failures >= GEO_LIMITS.breakerFailures) {
        this.openUntil = Date.now() + GEO_LIMITS.breakerMs;
        this.failures = 0;
      }
      throw error instanceof ProviderUnavailableError
        ? error
        : new ProviderUnavailableError('NETWORK');
    }
  }
}

export const nominatimProvider = new NominatimProvider();
