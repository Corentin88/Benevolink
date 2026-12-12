/**
 * Connexion : un compte inconnu subit la même vérification Argon2 qu'un compte existant
 * (empreinte factice), pour que le temps de réponse ne révèle pas si l'adresse est inscrite.
 */
import { randomBytes } from 'node:crypto';
import * as argon2 from 'argon2';
import { JwtService } from '@nestjs/jwt';
import { AuthService } from './auth.service';
import type { UserService } from 'src/user/user.service';

// Vraie bibliothèque, fonctions observables
jest.mock('argon2', () => {
  const actual = jest.requireActual<typeof import('argon2')>('argon2');
  return {
    ...actual,
    hash: jest.fn(actual.hash),
    verify: jest.fn(actual.verify),
  };
});
const verify = argon2.verify as jest.MockedFunction<typeof argon2.verify>;

// Valeurs générées en mémoire à chaque exécution
const PASSWORD = randomBytes(16).toString('base64url');
const OTHER_PASSWORD = randomBytes(16).toString('base64url');

describe('AuthService.verifyLoginPassword', () => {
  const service = new AuthService({} as UserService, new JwtService());
  let hashed: string;

  beforeAll(async () => {
    hashed = await argon2.hash(PASSWORD);
  });

  beforeEach(() => verify.mockClear());

  it('compte existant : vrai pour le bon mot de passe, faux sinon', async () => {
    await expect(service.verifyLoginPassword(hashed, PASSWORD)).resolves.toBe(
      true,
    );
    await expect(
      service.verifyLoginPassword(hashed, OTHER_PASSWORD),
    ).resolves.toBe(false);
  });

  it('compte inconnu : refus APRÈS une vérification Argon2 complète (empreinte factice)', async () => {
    await expect(service.verifyLoginPassword(null, PASSWORD)).resolves.toBe(
      false,
    );
    await expect(
      service.verifyLoginPassword(undefined, OTHER_PASSWORD),
    ).resolves.toBe(false);
    expect(verify).toHaveBeenCalledTimes(2);
    // Empreinte Argon2 valide, différente à chaque processus, jamais celle d'un compte
    const [dummy] = verify.mock.calls[0];
    expect(dummy).toMatch(/^\$argon2id\$/);
    expect(dummy).not.toBe(hashed);
    expect(verify.mock.calls[1][0]).toBe(dummy);
  });

  it("le mot de passe fourni ne valide jamais l'empreinte factice", async () => {
    const results = await Promise.all(
      Array.from({ length: 3 }, () =>
        service.verifyLoginPassword(null, randomBytes(8).toString('hex')),
      ),
    );
    expect(results).toEqual([false, false, false]);
  });
});
