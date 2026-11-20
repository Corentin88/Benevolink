import { NominatimProvider, ProviderUnavailableError } from './geo-provider';

/** Lot 8 — politique d'utilisation de Nominatim (fournisseur simulé, aucun réseau). */
describe('Nominatim : débit, cache, identification', () => {
  const ok = () =>
    jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve([{ lat: '50.85', lon: '4.35' }]),
    });

  it('une requête par seconde au plus, même en rafale', async () => {
    const fetchImpl = ok();
    const at: number[] = [];
    fetchImpl.mockImplementation(() => {
      at.push(Date.now());
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve([]),
      });
    });
    const p = new NominatimProvider(fetchImpl, 'http://nominatim.test', 200);
    await Promise.all(
      ['a', 'b', 'c'].map((q) => p.geocode(`rue ${q}, Bruxelles`)),
    );
    expect(at).toHaveLength(3);
    for (let i = 1; i < at.length; i++)
      expect(at[i] - at[i - 1]).toBeGreaterThanOrEqual(190);
  });

  it('cache : adresse identique jamais redemandée ; User-Agent identifiant', async () => {
    const fetchImpl = ok();
    const p = new NominatimProvider(fetchImpl, 'http://nominatim.test', 0);
    expect(await p.geocode('Grand-Place, Bruxelles')).toEqual({
      lat: 50.85,
      lng: 4.35,
    });
    await p.geocode('  grand-place,   bruxelles ');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as [
      string,
      { headers: Record<string, string> },
    ];
    expect(url).toContain('/search?format=jsonv2&limit=1');
    expect(init.headers['User-Agent']).toMatch(/benevolink/);
  });

  it('quota et pannes : coupe-circuit', async () => {
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        json: () => Promise.resolve({}),
      })
      .mockRejectedValue(new Error('réseau'));
    const p = new NominatimProvider(fetchImpl, 'http://nominatim.test', 0);
    await expect(p.geocode('a')).rejects.toMatchObject({ code: 'QUOTA' });
    await expect(p.geocode('b')).rejects.toBeInstanceOf(
      ProviderUnavailableError,
    );
    await expect(p.geocode('c')).rejects.toBeInstanceOf(
      ProviderUnavailableError,
    );
    await expect(p.geocode('d')).rejects.toMatchObject({
      code: 'CIRCUIT_OPEN',
    });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });
});
