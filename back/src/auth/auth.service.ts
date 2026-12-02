import { Injectable } from '@nestjs/common';
import { JwtService, type JwtSignOptions } from '@nestjs/jwt';
import { Response } from 'express';
import { randomBytes } from 'node:crypto';
import { UserService } from 'src/user/user.service';
import { hashSecret, verifySecret } from './password';
import { credentialVersion, type AccessTokenPayload } from './session.service';

/** Durée d'expiration lue dans l'environnement (ex. « 15m », « 7d »), au format attendu par jsonwebtoken. */
type JwtExpiresIn = JwtSignOptions['expiresIn'];

@Injectable()
export class AuthService {
  constructor(
    private readonly userService: UserService,
    private readonly jwtService: JwtService,
  ) {}

  async hash(data: string): Promise<string> {
    return hashSecret(data);
  }

  async compare(hashed: string, notHashed: string): Promise<boolean> {
    return verifySecret(hashed, notHashed);
  }

  /** Empreinte d'un secret aléatoire jamais divulgué, calculée une fois par processus. */
  private dummyHash?: Promise<string>;

  /**
   * Mot de passe de connexion : un compte inconnu subit la même vérification Argon2 (contre une
   * empreinte factice) qu'un compte existant, et la réponse arrive dans le même délai. Le temps
   * de réponse ne révèle donc pas si l'adresse est inscrite.
   */
  async verifyLoginPassword(
    hashed: string | null | undefined,
    password: string,
  ): Promise<boolean> {
    if (hashed) return verifySecret(hashed, password);
    this.dummyHash ??= hashSecret(randomBytes(32).toString('base64url'));
    await verifySecret(await this.dummyHash, password).catch(() => false);
    return false;
  }

  extractTokenFromCookie(cookie: string | null): string | undefined {
    if (!cookie) throw new Error('No cookie found');

    const cookies = cookie.split(';');
    for (const c of cookies) {
      const [key, value] = c.trim().split('=');
      if (key === 'refresh_token') return value;
    }
    return undefined;
  }

  /*
    async extractTokenFromCookie(cookie: string | null): Promise<string | undefined> {
        if (!cookie) throw new Error

        const [key, token] = cookie.split("=")

        return key === "refresh_token" ? token : undefined
    }
*/
  insertCookie(name: string, cookie: string, response: Response): Response {
    response.cookie(name, cookie, {
      maxAge: 3600000 * 24 * 7,
      path: '/auth',
      sameSite: (process.env.COOKIE_SAME_SITE as 'strict' | 'none') || 'strict',
      secure: process.env.COOKIE_SECURE === 'true',
      httpOnly: true,
      // signed: true,
      // domain: "monSite.com"
    });
    return response;
  }

  /**
   * Jetons d'une nouvelle session. `passwordHash` : empreinte ACTUELLE du mot de passe (après
   * écriture, lors d'un changement), dont la version est liée au jeton d'accès.
   */
  async _createUserTokens(
    identity: Pick<AccessTokenPayload, 'userId' | 'role'>,
    passwordHash: string,
  ): Promise<{ accessToken: string; refreshToken: string }> {
    const payload: AccessTokenPayload = {
      userId: identity.userId,
      role: identity.role,
      sv: credentialVersion(passwordHash),
    };
    const accessToken = await this.jwtService.signAsync(payload, {
      expiresIn: process.env.TIME_ACCESS_TOKEN as JwtExpiresIn,
      algorithm: 'HS256',
    });
    const refreshToken = await this.jwtService.signAsync(payload, {
      expiresIn: process.env.TIME_REFRESH_TOKEN as JwtExpiresIn,
      algorithm: 'HS256',
      secret: process.env.REFRESH_SECRET_KEY,
    });

    const hashedToken = await this.hash(refreshToken);
    await this.userService.setRefreshToken(payload.userId, hashedToken);

    return {
      accessToken,
      refreshToken,
    };
  }

  async logout(userId: number): Promise<void> {
    await this.userService.setRefreshToken(userId, null);
  }
}
