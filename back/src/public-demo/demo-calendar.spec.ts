import { localDayStart, localParts } from 'src/discovery/discovery-rules';
import {
  DEMO_EVENT_TARGET,
  futureDemoDates,
  initialDemoDates,
} from './demo-calendar';

describe('Calendrier de la démonstration publique', () => {
  const now = new Date('2026-03-26T14:00:00Z');

  it('répartit 24 événements dans la fenêtre locale de 30 jours, y compris au changement d’heure', () => {
    const dates = futureDemoDates(now, new Set(), 0);
    expect(dates).toHaveLength(DEMO_EVENT_TARGET);
    expect(new Set(dates.map((date) => date.key)).size).toBe(DEMO_EVENT_TARGET);
    expect(
      dates.every(({ start }) => start > now && start < localDayStart(now, 30)),
    ).toBe(true);
    expect(dates.every(({ start }) => localParts(start).hour === 14)).toBe(
      true,
    );
    expect(dates.some(({ start }) => start.getUTCHours() === 13)).toBe(true);
    expect(dates.some(({ start }) => start.getUTCHours() === 12)).toBe(true);
  });

  it('renouvelle seulement le déficit et ne ressuscite pas une occurrence annulée', () => {
    const dates = futureDemoDates(now, new Set(), 0);
    const taken = new Set(dates.map(({ key }) => key));
    expect(futureDemoDates(now, taken, DEMO_EVENT_TARGET)).toEqual([]);
    const renewed = futureDemoDates(now, taken, DEMO_EVENT_TARGET - 2);
    expect(renewed).toHaveLength(2);
    expect(renewed.every(({ key }) => !taken.has(key))).toBe(true);
  });

  it('utilise les mêmes identifiants pour les exemples historiques à chaque exécution', () => {
    const first = initialDemoDates(now);
    const later = initialDemoDates(new Date('2026-04-04T18:00:00Z'));
    expect(first.map(({ key }) => key)).toEqual(later.map(({ key }) => key));
    expect(first.filter(({ end }) => end < now)).toHaveLength(6);
    expect(first.at(-1)?.start.getTime()).toBeLessThan(now.getTime());
    expect(first.at(-1)?.end.getTime()).toBeGreaterThan(now.getTime());
  });
});
