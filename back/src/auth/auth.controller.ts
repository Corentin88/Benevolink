import {
  Controller,
  Post,
  Body,
  BadRequestException,
  NotFoundException,
  ConflictException,
  Req,
  Res,
  Get,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthService } from './auth.service';
import { JwtService } from '@nestjs/jwt';
import { UserService } from 'src/user/user.service';
import { LoginDto } from './dto/login-dto';
import { user } from 'prisma/generated/prisma/client';
import { CreateUserDto } from 'src/user/dto/create-user.dto';
import { Public } from 'src/utils/decorators/public-decorators';
import type { Request, Response } from 'express';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { assertSelfAssignableRole } from './signup-role.policy';
import type { AuthenticatedRequest } from './authenticated-request';
import type { AccessTokenPayload } from './session.service';

// Limites de fréquence par adresse IP (ThrottlerGuard global)
export const LOGIN_LIMIT = 5;
export const LOGIN_TTL_MS = 60_000;
export const SIGNUP_LIMIT = 10;
export const SIGNUP_TTL_MS = 3_600_000;

type AuthResponse = {
  accessToken: string;
  user: Omit<user, 'password' | 'refreshToken' | 'mail'>;
};

//@Public()
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly userService: UserService,
    private readonly jwtService: JwtService,
  ) {}

  @Public()
  @Post('signup')
  // Limite les créations de comptes en masse depuis une même adresse IP
  @Throttle({ default: { limit: SIGNUP_LIMIT, ttl: SIGNUP_TTL_MS } })
  async signup(
    @Body() body: CreateUserDto,
  ): Promise<Omit<user, 'password' | 'refreshToken'>> {
    // S2 : jamais de rôle admin via l'inscription publique (voir POST /user pour le back-office)
    assertSelfAssignableRole(body.role);
    const count = await this.userService.countByEmail(body.mail);
    if (count) throw new ConflictException('Email already exists');
    return this.userService.create(body);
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
      if (user === null) throw new NotFoundException('Email not found');

      if (!(await this.authService.compare(user.password, body.password)))
        throw new Error();

      const payload = { userId: user.id, role: user.role };

      const { accessToken, refreshToken } =
        await this.authService._createUserTokens(payload);

      this.authService.insertCookie('refresh_token', refreshToken, response);
      const { password, refreshToken: _, mail, ...userPublic } = user;
      return { accessToken, user: userPublic };
    } catch {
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
      if (!user.refreshToken) throw new Error('No refresh token in user'); // gérer le null
      // compare the token with the hashed refreshToken in DB for this user.id
      if (
        !(await this.authService.compare(user.refreshToken, refreshTokenCookie))
      )
        throw new Error("Token doesn't match with hashed token");

      //generate tokens
      const payload = { userId: user.id, role: user.role };
      const { accessToken, refreshToken } =
        await this.authService._createUserTokens(payload);
      const { password, refreshToken: _, mail, ...userPublic } = user;

      // insert new refreshToken in user info in DB
      this.authService.insertCookie('refresh_token', refreshToken, response);

      return {
        accessToken,
        user: userPublic,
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
}
