import { corsOrigins } from './cors-origins';

describe('corsOrigins', () => {
  it('localhost ↔ 127.0.0.1 : les deux origines locales, même port', () => {
    expect(corsOrigins('http://localhost')).toEqual([
      'http://localhost',
      'http://127.0.0.1',
    ]);
    expect(corsOrigins('http://127.0.0.1:5173/')).toEqual([
      'http://127.0.0.1:5173',
      'http://localhost:5173',
    ]);
  });

  it('domaine réel : seule origine configurée ; absente ou invalide : aucune', () => {
    expect(corsOrigins('https://benevolink.fr')).toEqual([
      'https://benevolink.fr',
    ]);
    expect(corsOrigins(undefined)).toEqual([]);
    expect(corsOrigins('pas une url')).toEqual([]);
  });
});
