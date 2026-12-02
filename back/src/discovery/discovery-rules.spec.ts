import {
  correctWord,
  durationBucket,
  editDistance,
  localParts,
  normalizeText,
  periodRange,
  slotUrgency,
  timeOfDay,
  tokenize,
  wordMatch,
  zonedMidnight,
} from './discovery-rules';
import { boundingBox, haversineKm, inBBox, parseBBox } from './geo';
import { buildIcs, foldLine } from './ics';
import {
  effectivePractical,
  practicalMatches,
  sanitizePractical,
} from './practical-info';
import { parseCriteria, storableCriteria } from './search-criteria';
import { H } from 'src/testing/helpers';

describe('Lot 8 — règles pures de découverte', () => {
  describe('fuseau Europe/Paris et périodes (6.4)', () => {
    it('minuit local, heure d’été et d’hiver', () => {
      expect(zonedMidnight(2026, 7, 14).toISOString()).toBe(
        '2026-07-13T22:00:00.000Z',
      );
      expect(zonedMidnight(2026, 12, 25).toISOString()).toBe(
        '2026-12-24T23:00:00.000Z',
      );
      // jour du passage à l'heure d'hiver : 25 octobre 2026
      expect(zonedMidnight(2026, 10, 25).toISOString()).toBe(
        '2026-10-24T22:00:00.000Z',
      );
      expect(zonedMidnight(2026, 10, 26).toISOString()).toBe(
        '2026-10-25T23:00:00.000Z',
      );
    });

    it('aujourd’hui, demain, semaine glissante', () => {
      const now = new Date('2026-11-20T10:00:00Z'); // vendredi
      const today = periodRange('today', now)!;
      expect(today.from.toISOString()).toBe('2026-11-19T23:00:00.000Z');
      expect(today.to.toISOString()).toBe('2026-11-20T23:00:00.000Z');
      expect(periodRange('tomorrow', now)!.from.toISOString()).toBe(
        '2026-11-20T23:00:00.000Z',
      );
      expect(periodRange('week', now)!.to.toISOString()).toBe(
        '2026-11-26T23:00:00.000Z',
      );
    });

    it('week-end : samedi-dimanche à venir, ou en cours le dimanche', () => {
      const friday = periodRange('weekend', new Date('2026-11-20T10:00:00Z'))!;
      expect(friday.from.toISOString()).toBe('2026-11-20T23:00:00.000Z');
      expect(friday.to.toISOString()).toBe('2026-11-22T23:00:00.000Z');
      const sunday = periodRange('weekend', new Date('2026-11-22T10:00:00Z'))!;
      expect(sunday.from.toISOString()).toBe('2026-11-20T23:00:00.000Z');
    });

    it('dates libres incluses, dernier jour compris', () => {
      const r = periodRange('custom', new Date(), {
        from: '2026-10-24',
        to: '2026-10-25',
      })!;
      expect(r.from.toISOString()).toBe('2026-10-23T22:00:00.000Z');
      expect(r.to.toISOString()).toBe('2026-10-25T23:00:00.000Z');
      expect(
        periodRange('custom', new Date(), { from: '2026-02-30' }),
      ).toBeNull();
    });
  });

  describe('créneaux (6.4)', () => {
    it('durée, tranche horaire locale', () => {
      const s = new Date('2026-07-01T07:00:00Z'); // 9 h à Paris
      expect(durationBucket(s, new Date(s.getTime() + 90 * 60_000))).toBe(
        'lt2',
      );
      expect(durationBucket(s, new Date(s.getTime() + 2 * H))).toBe('2to4');
      expect(durationBucket(s, new Date(s.getTime() + 8 * H))).toBe('gt8');
      expect(timeOfDay(s)).toBe('morning');
      expect(timeOfDay(new Date('2026-07-01T20:30:00Z'))).toBe('night'); // 22 h 30
      expect(localParts(new Date('2026-07-01T20:30:00Z')).hour).toBe(22);
    });

    it('urgence : seulement créneau ouvert, incomplet et futur', () => {
      const now = new Date('2026-11-20T10:00:00Z');
      const at = (h: number) => new Date(now.getTime() + h * H);
      expect(slotUrgency({ start: at(10), open: true, free: 2 }, now)).toBe(
        'urgent',
      );
      expect(slotUrgency({ start: at(72), open: true, free: 2 }, now)).toBe(
        'needed',
      );
      expect(slotUrgency({ start: at(24 * 8), open: true, free: 2 }, now)).toBe(
        'recruiting',
      );
      expect(
        slotUrgency({ start: at(10), open: true, free: 0 }, now),
      ).toBeNull();
      expect(
        slotUrgency({ start: at(10), open: false, free: 3 }, now),
      ).toBeNull();
      expect(
        slotUrgency({ start: at(-1), open: true, free: 3 }, now),
      ).toBeNull();
    });
  });

  describe('texte et tolérance aux fautes (6.3)', () => {
    it('casse, accents, mots vides', () => {
      expect(normalizeText('Fête de l’Été !')).toBe('fete de l ete');
      expect(tokenize('Le festival des Arts')).toEqual(['festival', 'arts']);
      expect(wordMatch('fest', 'grand festival')).toBe(2);
      expect(wordMatch('tival', 'grand festival')).toBe(1);
    });

    it('distance d’édition avec transposition', () => {
      expect(editDistance('festvial', 'festival')).toBe(1);
      expect(editDistance('benevole', 'benevoles')).toBe(1);
      expect(editDistance('abc', 'xyz', 1)).toBe(2);
    });

    it('correction d’après le vocabulaire réel', () => {
      const vocab = new Map([
        ['festival', 5],
        ['festin', 1],
        ['nettoyage', 2],
      ]);
      expect(correctWord('festvial', vocab)).toBe('festival');
      expect(correctWord('netoyage', vocab)).toBe('nettoyage');
      expect(correctWord('fest', vocab)).toBeNull(); // préfixe connu
      expect(correctWord('abc', vocab)).toBeNull(); // trop court
      expect(correctWord('zzzzzz', vocab)).toBeNull();
    });
  });

  describe('géographie (6.5, 6.15)', () => {
    it('haversine et rectangle englobant', () => {
      const metz = { lat: 49.1193, lng: 6.1757 };
      const nancy = { lat: 48.6921, lng: 6.1844 };
      expect(haversineKm(metz, nancy)).toBeGreaterThan(46);
      expect(haversineKm(metz, nancy)).toBeLessThan(49);
      const box = boundingBox(metz, 50);
      expect(inBBox(nancy, box)).toBe(true);
      expect(inBBox(nancy, boundingBox(metz, 40))).toBe(false);
      expect(parseBBox('6,48,7,49')).toEqual({
        minLng: 6,
        minLat: 48,
        maxLng: 7,
        maxLat: 49,
      });
      expect(parseBBox('7,48,6,49')).toBeNull();
    });
  });

  describe('critères (6.4, 6.9)', () => {
    it('coordonnées arrondies, listes, valeurs refusées', () => {
      const c = parseCriteria({
        lat: '49.119345',
        lng: '6.175712',
        radius: '10',
        types: 'Sport,Culture',
      });
      expect(c.center).toEqual({ lat: 49.12, lng: 6.18 });
      expect(c.types).toEqual(['Sport', 'Culture']);
      expect(() => parseCriteria({ duration: 'eternal' })).toThrow();
      expect(() =>
        parseCriteria({ radius: '500', lat: '1', lng: '1' }),
      ).toThrow();
    });

    it('enregistrement : période relative symbolique, sans pagination', () => {
      const stored = storableCriteria({
        q: 'fête',
        period: 'weekend',
        page: '3',
        lat: '49.1234',
        lng: '6.1',
      });
      expect(stored).toEqual({
        mode: 'events',
        q: 'fête',
        period: 'weekend',
        radius: '20',
        lat: '49.12',
        lng: '6.1',
      });
    });
  });

  describe('informations pratiques (6.7)', () => {
    it('validation, priorité de la mission, filtre', () => {
      expect(
        sanitizePractical({ meal: true, minAge: 16, dressCode: ' gilet ' }),
      ).toEqual({
        meal: true,
        minAge: 16,
        dressCode: 'gilet',
      });
      expect(sanitizePractical({})).toBeNull();
      expect(() => sanitizePractical({ meal: 'oui' })).toThrow();
      expect(() => sanitizePractical({ pool: true })).toThrow();
      const eff = effectivePractical(
        { meal: true, parking: true },
        { meal: false },
      );
      expect(eff).toEqual({ meal: false, parking: true });
      expect(practicalMatches(eff, ['parking'])).toBe(true);
      expect(practicalMatches(eff, ['meal'])).toBe(false);
    });
  });

  describe('iCalendar (6.12)', () => {
    it('format, échappement, repli à 75 octets', () => {
      const ics = buildIcs([
        {
          uid: 'assignment-1@benevolink',
          start: new Date('2026-12-01T08:00:00Z'),
          end: new Date('2026-12-01T12:00:00Z'),
          stamp: new Date('2026-11-20T10:00:00Z'),
          summary: 'Accueil, buvette; café',
          location: 'Metz',
        },
      ]);
      expect(ics).toContain('BEGIN:VCALENDAR\r\n');
      expect(ics).toContain('DTSTART:20261201T080000Z');
      expect(ics).toContain('SUMMARY:Accueil\\, buvette\\; café');
      expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
      const long = foldLine(`DESCRIPTION:${'é'.repeat(100)}`);
      for (const line of long.split('\r\n'))
        expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
    });
  });
});
