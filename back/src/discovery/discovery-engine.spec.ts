import { normalizeText } from './discovery-rules';
import {
  evaluate,
  sortHits,
  type Candidate,
  type CandidateTask,
  type EventHit,
  type SlotHit,
} from './discovery-engine';
import {
  diversify,
  recommendationScore,
  type PersonalProfile,
} from './recommendation';
import { parseCriteria } from './search-criteria';
import {
  GeoProvider,
  GEO_LIMITS,
  ProviderUnavailableError,
} from 'src/utils/serviceGeoLoc/geo-provider';
import { H } from 'src/testing/helpers';

const NOW = new Date('2026-11-20T10:00:00Z');
const at = (h: number) => new Date(NOW.getTime() + h * H);
const METZ = { lat: 49.12, lng: 6.18, city: 'Metz', addressId: 1 };
const NANCY = { lat: 48.69, lng: 6.18, city: 'Nancy', addressId: 2 };

let ids = 100;
function task(
  p: Partial<CandidateTask> & { slots: CandidateTask['slots'] },
): CandidateTask {
  const name = p.name ?? 'Accueil';
  return {
    id: ids++,
    name,
    description: '',
    phase: 'during',
    categories: [],
    skills: [],
    practical: {},
    place: null,
    nameN: normalizeText(name),
    descN: '',
    categoriesN: normalizeText((p.categories ?? []).join(' ')),
    skillsN: normalizeText((p.skills ?? []).join(' ')),
    ...p,
  };
}
const slot = (startH: number, hours: number, free: number, open = true) => ({
  id: ids++,
  start: at(startH),
  end: at(startH + hours),
  capacity: Math.max(free, 1),
  open,
  free,
});
function event(p: Partial<Candidate> & { id: number }): Candidate {
  const name = p.name ?? `Événement ${p.id}`;
  return {
    status: 'published',
    start: at(24),
    end: at(48),
    timezone: 'Europe/Paris',
    publishedAt: NOW,
    organization: { id: 1, name: 'Asso' },
    orgDomains: [],
    types: [],
    practical: {},
    place: METZ,
    tasks: [],
    nameN: normalizeText(name),
    descN: '',
    orgN: 'asso',
    typesN: normalizeText((p.types ?? []).join(' ')),
    ...p,
    name,
  };
}
const run = (
  cands: Candidate[],
  raw: Record<string, unknown>,
  words: string[] = [],
) =>
  evaluate(
    cands,
    parseCriteria(raw, NOW),
    words.map((w) => [{ word: w, weight: 1 }]),
    NOW,
  );

describe('Lot 8 — moteur de recherche', () => {
  it('même créneau : catégorie et horaire satisfaits par un seul créneau', () => {
    // Mission A (logistique) le matin, mission B (buvette) le soir : « logistique + soir » ne
    // doit pas correspondre par combinaison de deux créneaux différents.
    const morning = slot(24, 3, 2); // 11 h à Paris
    const evening = slot(32, 3, 2); // 19 h
    const e = event({
      id: 1,
      tasks: [
        task({ categories: ['Logistique'], slots: [morning] }),
        task({ categories: ['Buvette'], slots: [evening] }),
      ],
    });
    expect(
      run([e], { categories: 'Logistique', timeOfDay: 'evening' }).hits,
    ).toHaveLength(0);
    expect(
      run([e], { categories: 'Buvette', timeOfDay: 'evening' }).hits,
    ).toHaveLength(1);
    const missions = run([e], { mode: 'missions', categories: 'Logistique' })
      .hits as SlotHit[];
    expect(missions.map((h) => h.view.slot.id)).toEqual([morning.id]);
  });

  it('lieu réel du créneau : adresse spécifique de mission prioritaire', () => {
    const e = event({
      id: 2,
      place: METZ,
      tasks: [
        task({
          place: NANCY,
          categories: ['Transport'],
          slots: [slot(24, 2, 1)],
        }),
      ],
    });
    const nearNancy = { lat: 48.69, lng: 6.18, radius: 5 };
    expect(
      run([e], { ...nearNancy, categories: 'Transport' }).hits,
    ).toHaveLength(1);
    expect(
      run([e], { lat: 49.12, lng: 6.18, radius: 5, categories: 'Transport' })
        .hits,
    ).toHaveLength(0);
    // sans critère de mission : l'événement (Metz) ou l'une de ses missions (Nancy) suffit
    expect(run([e], nearNancy).hits).toHaveLength(1);
  });

  it('non localisable : exclu d’une recherche géographique, compté, gardé sinon', () => {
    const e = event({ id: 3, place: null, tasks: [] });
    const geo = run([e], { lat: 49.12, lng: 6.18, radius: 20 });
    expect(geo.hits).toHaveLength(0);
    expect(geo.unlocated).toBe(1);
    expect(run([e], {}).hits).toHaveLength(1);
  });

  it('complet et sans mission visibles ; filtre places et liste d’attente', () => {
    const full = event({ id: 4, tasks: [task({ slots: [slot(30, 2, 0)] })] });
    const empty = event({ id: 5, tasks: [] });
    const open = event({ id: 6, tasks: [task({ slots: [slot(30, 2, 3)] })] });
    expect(run([full, empty, open], {}).hits).toHaveLength(3);
    expect(
      run([full, empty, open], { availability: 'available' }).hits.map(
        (h) => h.candidate.id,
      ),
    ).toEqual([6]);
    expect(
      run([full, empty, open], { availability: 'waitlist' }).hits.map(
        (h) => h.candidate.id,
      ),
    ).toEqual([4]);
    const card = run([full], {}).hits[0] as EventHit;
    expect(card.freeSeats).toBe(0);
  });

  it('texte : une mission permet de trouver son événement ; mots multiples (ET)', () => {
    const e = event({
      id: 7,
      name: 'Fête du quartier',
      tasks: [task({ name: 'Tenue de la buvette', slots: [slot(30, 2, 1)] })],
    });
    expect(run([e], {}, ['buvette']).hits).toHaveLength(1);
    expect(run([e], {}, ['fete', 'buvette']).hits).toHaveLength(1);
    expect(run([e], {}, ['fete', 'concert']).hits).toHaveLength(0);
  });

  it('tri total stable : pagination sans doublon', () => {
    const many = Array.from({ length: 45 }, (_, i) =>
      event({ id: 1000 + i, start: at(24) }),
    );
    const sorted = sortHits(run(many, {}).hits, 'date');
    const pages = [0, 1, 2].map((p) =>
      sorted.slice(p * 20, p * 20 + 20).map((h) => h.candidate.id),
    );
    const all = pages.flat();
    expect(new Set(all).size).toBe(45);
    expect(
      sortHits(run([...many].reverse(), {}).hits, 'date').map(
        (h) => h.candidate.id,
      ),
    ).toEqual(all);
  });

  it('distance : tri croissant, non localisés à la fin', () => {
    const far = event({ id: 10, place: NANCY });
    const near = event({ id: 11, place: METZ });
    const hits = sortHits(
      run([far, near], { lat: 49.12, lng: 6.18, radius: 100 }).hits,
      'distance',
    );
    expect(hits.map((h) => h.candidate.id)).toEqual([11, 10]);
  });
});

describe('Lot 8 — recommandations (6.13)', () => {
  const profile = (p: Partial<PersonalProfile> = {}): PersonalProfile => ({
    userId: 1,
    location: null,
    preferredTypes: new Set(),
    preferredCategories: new Set(),
    followedOrgs: new Set(),
    skills: new Set(),
    favoriteEvents: new Set(),
    favoriteSlots: new Set(),
    favoriteTypes: new Set(),
    favoriteOrgs: new Set(),
    pastTypes: new Set(),
    pastOrgs: new Set(),
    savedTypes: new Set(),
    savedCategories: new Set(),
    savedWords: new Set(),
    engagedEvents: new Set(),
    isNew: false,
    ...p,
  });

  it('proximité très importante, type préféré important, déterministe', () => {
    const near = event({ id: 20, place: METZ, start: at(24 * 30) });
    const far = event({
      id: 21,
      place: NANCY,
      types: ['Sport'],
      start: at(24 * 30),
    });
    const p = profile({
      location: { lat: 49.12, lng: 6.18, radiusKm: 20 },
      preferredTypes: new Set(['Sport']),
    });
    const hits = run([near, far], {}).hits;
    const [sNear, sFar] = hits.map((h) => recommendationScore(h, p, NOW));
    expect(sNear).toBeGreaterThan(sFar);
    expect(recommendationScore(hits[0], p, NOW)).toBe(sNear);
  });

  it('diversité : 3 par association au plus, répétitions limitées', () => {
    const list = Array.from({ length: 10 }, (_, i) =>
      event({ id: 30 + i, organization: { id: i < 6 ? 1 : 2, name: 'x' } }),
    );
    const hits = run(list, {}).hits;
    const seen = new Map<number, number>();
    const first = diversify(hits, 12, seen);
    expect(
      first.filter((h) => h.candidate.organization?.id === 1),
    ).toHaveLength(3);
    const second = diversify(hits, 12, seen);
    const third = diversify(hits, 12, seen);
    // un événement montré deux fois (sections 1 et 2) ne réapparaît plus
    const twice = first
      .filter((h) => second.includes(h))
      .map((h) => h.candidate.id);
    expect(twice.length).toBeGreaterThan(0);
    expect(third.some((h) => twice.includes(h.candidate.id))).toBe(false);
    expect(diversify(hits, 12, seen, { exempt: true })).toHaveLength(10); // favoris, suivis
  });
});

describe('Lot 8 — fournisseur de géocodage simulé (6.5)', () => {
  const feature = {
    geometry: { coordinates: [6.18, 49.12] },
    properties: { label: 'Metz', city: 'Metz', postcode: '57000' },
  };

  it('cache : un seul appel pour deux recherches identiques', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ features: [feature] }),
    });
    const provider = new GeoProvider(fetchImpl, 'http://geo.test');
    expect(await provider.search('Metz')).toEqual([
      { label: 'Metz', city: 'Metz', postcode: '57000', lat: 49.12, lng: 6.18 },
    ]);
    await provider.search('  metz ');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(provider.stats.cacheHits).toBe(1);
  });

  it('quota (429), panne, coupe-circuit puis reprise', async () => {
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        json: () => Promise.resolve({}),
      })
      .mockRejectedValue(new Error('réseau'));
    const provider = new GeoProvider(fetchImpl, 'http://geo.test');
    await expect(provider.search('a1')).rejects.toMatchObject({
      code: 'QUOTA',
    });
    await expect(provider.search('a2')).rejects.toBeInstanceOf(
      ProviderUnavailableError,
    );
    await expect(provider.search('a3')).rejects.toBeInstanceOf(
      ProviderUnavailableError,
    );
    expect(provider.available).toBe(false);
    await expect(provider.search('a4')).rejects.toMatchObject({
      code: 'CIRCUIT_OPEN',
    });
    expect(fetchImpl).toHaveBeenCalledTimes(GEO_LIMITS.breakerFailures);
  });

  it('limitation de débit locale', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ features: [] }),
    });
    const provider = new GeoProvider(fetchImpl, 'http://geo.test');
    const results = await Promise.allSettled(
      Array.from({ length: GEO_LIMITS.ratePerSecond + 5 }, (_, i) =>
        provider.search(`ville ${i}`),
      ),
    );
    expect(
      results.filter((r) => r.status === 'rejected').length,
    ).toBeGreaterThanOrEqual(4);
    expect(provider.stats.throttled).toBeGreaterThanOrEqual(4);
  });

  it('position arrondie avant envoi', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ features: [feature] }),
    });
    const provider = new GeoProvider(fetchImpl, 'http://geo.test');
    await provider.reverse(49.1193456, 6.1757123);
    const url = String(fetchImpl.mock.calls[0][0]);
    expect(url).toContain('lat=49.119');
    expect(url).toContain('lon=6.176');
    expect(url).not.toContain('49.1193456');
  });
});
