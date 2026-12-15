import {
  Controller,
  Post,
  Body,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ConflictException,
  Req,
  Res,
  Get,
  UnauthorizedException,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { AuthService } from './auth.service';
import { JwtService } from '@nestjs/jwt';
import { UserService } from 'src/user/user.service';
import { LoginDto } from './dto/login-dto';
import { user, user_role } from 'prisma/generated/prisma/client';
import { CreateUserDto } from 'src/user/dto/create-user.dto';
import { Public } from 'src/utils/decorators/public-decorators';
import type { Request, Response } from 'express';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { assertSelfAssignableRole } from './signup-role.policy';
import type { AuthenticatedRequest } from './authenticated-request';
import type { AccessTokenPayload } from './session.service';

const accountSuspended = () =>
  new ForbiddenException({
    statusCode: 403,
    message:
      'Votre compte est suspendu par l’administration. Contactez le support pour plus d’informations.',
    code: 'ACCOUNT_SUSPENDED',
  });
import {
  AccountSecurityService,
  FORGOT_PASSWORD_MESSAGE,
} from './account-security/account-security.service';
import {
  ForgotPasswordDto,
  ResetPasswordDto,
  VerifyEmailDto,
} from './dto/account-security.dto';
import type { SafeUser } from 'src/user/user.service';

// Limites de fréquence par adresse IP (ThrottlerGuard global)
export const LOGIN_LIMIT = 5;
export const LOGIN_TTL_MS = 60_000;
export const SIGNUP_LIMIT = 10;
export const SIGNUP_TTL_MS = 3_600_000;
const HOUR_MS = 3_600_000;
export const VERIFY_SEND_LIMIT = 5; // par heure
export const VERIFY_LIMIT = 30; // par heure
export const FORGOT_LIMIT = 3; // par heure
export const RESET_LIMIT = 10; // par heure

/** Utilisateur de session : champs publics + état de vérification de l'adresse. */
type SessionUser = Omit<
  user,
  'password' | 'refreshToken' | 'mail' | 'email_verified_at'
> & { emailVerified: boolean };

type AuthResponse = {
  accessToken: string;
  user: SessionUser;
};

const toSessionUser = (account: user): SessionUser => {
  const {
    password: _password,
    refreshToken: _refreshToken,
    mail: _mail,
    email_verified_at,
    ...rest
  } = account;
  return { ...rest, emailVerified: !!email_verified_at };
};

//@Public()
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly userService: UserService,
    private readonly jwtService: JwtService,
    private readonly accountSecurity: AccountSecurityService,
  ) {}

  @Public()
  @Post('signup')
  // Limite les créations de comptes en masse depuis une même adresse IP
  @Throttle({ default: { limit: SIGNUP_LIMIT, ttl: SIGNUP_TTL_MS } })
  async signup(
    @Body() body: CreateUserDto,
  ): Promise<SafeUser & { emailVerified: boolean }> {
    // S2 : jamais de rôle admin via l'inscription publique (voir POST /user pour le back-office)
    assertSelfAssignableRole(body.role ?? user_role.volunteer);
    const count = await this.userService.countByEmail(body.mail);
    if (count) throw new ConflictException('Email already exists');
    // UserService.create émet le jeton et envoie l'e-mail de vérification (non bloquant)
    const created = await this.userService.create(body);
    return { ...created, emailVerified: !!created.email_verified_at };
  }

  @Public()
  @Post('login')
  // Limite les tentatives de connexion (force brute) depuis une même adresse IP
  @Throttle({ default: { limit: LOGIN_LIMIT, ttl: LOGIN_TTL_MS } })
  async login(
    @Req() req,
    @Body() body: LoginDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthResponse> {
    try {
      const user: user | null = await this.userService.findByEmailOrThrow(
        body.mail,
      );
      // Compte inconnu : même vérification Argon2 (empreinte factice), même délai, même erreur
      const valid = await this.authService.verifyLoginPassword(
        user?.demo_key ? undefined : user?.password,
        body.password,
      );
      if (!user || user.demo_key || !valid) throw new Error();
      // Lot 7i : suspension individuelle — révélée seulement après un mot de passe correct
      if (user.suspended_at) throw accountSuspended();

      const payload = { userId: user.id, role: user.role };

      const { accessToken, refreshToken } =
        await this.authService._createUserTokens(payload, user.password);

      this.authService.insertCookie('refresh_token', refreshToken, response);
      return { accessToken, user: toSessionUser(user) };
    } catch (e) {
      if (e instanceof ForbiddenException) throw e;
      throw new BadRequestException('Invalid credentials');
    }
  }

  @Public()
  @Get('refresh-token')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  async refreshToken(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthResponse> {
    //async refreshToken(@Req() request: Request, @Res({ passthrough: true }) response: Response): Promise<IResponse<{ accessToken: string , user: Omit<user, 'password' | 'refreshToken' | 'mail'>}>> {
    try {
      // check if cookie if present
      if (!request.headers.cookie) throw new Error('No cookie');

      // extract token from cookie
      const refreshTokenCookie = this.authService.extractTokenFromCookie(
        request.headers.cookie,
      );
      if (!refreshTokenCookie)
        throw new Error('No refreshtoken in cookies or no cookie');

      // const refreshToken = request.headers.cookie ? this.authService.extractTokenFromCookie(request.headers.cookie) : null
      // if (!refreshToken) throw new Error('No refreshtoken in cookies or no cookie')

      // verify token signature and expiration and get the payload
      const payloadRefresh =
        await this.jwtService.verifyAsync<AccessTokenPayload>(
          refreshTokenCookie,
          { secret: process.env.REFRESH_SECRET_KEY, algorithms: ['HS256'] },
        );

      // get user info from if in the token payload
      const user = await this.userService.findOne(payloadRefresh.userId);
      if (!user) throw new NotFoundException('User not found');
      if (user.demo_key) throw new Error('Demo account');
      if (!user.refreshToken) throw new Error('No refresh token in user'); // gérer le null
      if (user.suspended_at) throw new Error('Account suspended');
      // compare the token with the hashed refreshToken in DB for this user.id
      if (
        !(await this.authService.compare(user.refreshToken, refreshTokenCookie))
      )
        throw new Error("Token doesn't match with hashed token");

      //generate tokens
      const payload = { userId: user.id, role: user.role };
      const { accessToken, refreshToken } =
        await this.authService._createUserTokens(payload, user.password);
      // insert new refreshToken in user info in DB
      this.authService.insertCookie('refresh_token', refreshToken, response);

      return {
        accessToken,
        user: toSessionUser(user),
      };
    } catch {
      // Message unique : ne pas révéler la cause (cookie absent, jeton expiré, compte supprimé…)
      throw new UnauthorizedException('Session invalide');
    }
  }

  //@Roles(user_role.admin, user_role.volunteer, user_role.organisator)
  @Post('logout')
  @SkipThrottle()
  async logout(
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.logout(req.user.userId);
    res.clearCookie('refresh_token', { path: '/auth' });
    return result;
  }

  // ───────────────────────────── Vérification de l'adresse e-mail ─────────────────────────────

  /** Renvoie l'e-mail de vérification (202) ; 409 EMAIL_ALREADY_VERIFIED ; 429 si < 60 s. */
  @Post('verify-email/send')
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle({ default: { limit: VERIFY_SEND_LIMIT, ttl: HOUR_MS } })
  sendVerification(@Req() req: AuthenticatedRequest) {
    return this.accountSecurity.resendEmailVerification(req.user.userId);
  }

  /** Confirme l'adresse (200 `{ verified: true }`) ; 400 générique si le lien est invalide. */
  @Public()
  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: VERIFY_LIMIT, ttl: HOUR_MS } })
  verifyEmail(@Body() body: VerifyEmailDto) {
    return this.accountSecurity.verifyEmail(body.token);
  }

  // ───────────────────────────── Mot de passe oublié ─────────────────────────────

  /**
   * Toujours 202 avec le même message, que le compte existe ou non. Le traitement (jeton,
   * envoi) n'est pas attendu : le temps de réponse ne révèle rien.
   */
  @Public()
  @Post('password/forgot')
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle({ default: { limit: FORGOT_LIMIT, ttl: HOUR_MS } })
  forgotPassword(@Body() body: ForgotPasswordDto) {
    // Ne lève jamais ; garde-fou contre un rejet non géré
    this.accountSecurity.requestPasswordReset(body.mail).catch(() => undefined);
    return { message: FORGOT_PASSWORD_MESSAGE };
  }

  /** Nouveau mot de passe (200 `{ reset: true }`) ; toutes les sessions sont révoquées. */
  @Public()
  @Post('password/reset')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: RESET_LIMIT, ttl: HOUR_MS } })
  resetPassword(@Body() body: ResetPasswordDto) {
    return this.accountSecurity.resetPassword(body.token, body.password);
  }
}
