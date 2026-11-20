import { effectiveEventEnd } from './effective-end';

describe('effectiveEventEnd', () => {
  const d = (h: number) => new Date(Date.UTC(2026, 10, 19, h));

  it('mission after postérieure : fin de la mission', () => {
    expect(effectiveEventEnd(d(10), d(14))).toEqual(d(14));
  });

  it('missions dans la période : fin publique', () => {
    expect(effectiveEventEnd(d(10), d(8))).toEqual(d(10));
  });

  it('dates manquantes', () => {
    expect(effectiveEventEnd(null, d(8))).toEqual(d(8));
    expect(effectiveEventEnd(d(10), null)).toEqual(d(10));
    expect(effectiveEventEnd(null, null)).toBeNull();
  });
});
