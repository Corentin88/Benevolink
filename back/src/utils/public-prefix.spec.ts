import { publicPrefix } from './public-prefix';

describe('publicPrefix', () => {
  it('accepte un préfixe simple', () => {
    expect(publicPrefix('/api')).toBe('/api');
    expect(publicPrefix('/api/')).toBe('/api');
    expect(publicPrefix(['/v1/api'])).toBe('/v1/api');
  });

  it('ignore une valeur absente ou douteuse', () => {
    expect(publicPrefix(undefined)).toBe('');
    expect(publicPrefix('')).toBe('');
    expect(publicPrefix('api')).toBe('');
    expect(publicPrefix('//evil.example')).toBe('');
    expect(publicPrefix('/api/../x')).toBe('');
    expect(publicPrefix('/a?b')).toBe('');
    expect(publicPrefix('https://evil.example')).toBe('');
  });
});
