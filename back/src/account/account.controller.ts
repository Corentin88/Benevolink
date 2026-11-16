import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Patch,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import type { AuthenticatedRequest } from 'src/auth/authenticated-request';
import { AuthService } from 'src/auth/auth.service';
import { AccountSecurityService } from 'src/auth/account-security/account-security.service';
import { Public } from 'src/utils/decorators/public-decorators';
import { AccountService } from './account.service';
import {
  ChangePasswordDto,
  ConfirmEmailChangeDto,
  DeleteAccountDto,
  RequestEmailChangeDto,
} from './dto/account.dto';

const HOUR_MS = 3_600_000;
export const PASSWORD_CHANGE_LIMIT = 10; // par heure
export const EMAIL_CHANGE_LIMIT = 5; // par heure
export const EMAIL_CONFIRM_LIMIT = 30; // par heure
export const DELETE_ACCOUNT_LIMIT = 5; // par heure

/** Compte de l'utilisateur connecté : aucune route ne prend d'identifiant de compte. */
@Controller('account')
export class AccountController {
  constructor(
    private readonly accountService: AccountService,
    private readonly accountSecurity: AccountSecurityService,
    private readonly authService: AuthService,
  ) {}

  @Get()
  overview(@Req() req: AuthenticatedRequest) {
    return this.accountService.overview(req.user.userId);
  }

  /** 200 `{ accessToken }` + nouveau cookie de session ; les autres sessions sont révoquées. */
  @Patch('password')
  @Throttle({ default: { limit: PASSWORD_CHANGE_LIMIT, ttl: HOUR_MS } })
  async changePassword(
    @Req() req: AuthenticatedRequest,
    @Body() body: ChangePasswordDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { accessToken, refreshToken } =
      await this.accountService.changePassword(
        req.user.userId,
        body.currentPassword,
        body.newPassword,
      );
    this.authService.insertCookie('refresh_token', refreshToken, response);
    return { accessToken };
  }

  /** 202 `{ pendingMail }` : lien envoyé à la nouvelle adresse, l'actuelle reste active. */
  @Post('email')
  @HttpCode(202)
  @Throttle({ default: { limit: EMAIL_CHANGE_LIMIT, ttl: HOUR_MS } })
  requestEmailChange(
    @Req() req: AuthenticatedRequest,
    @Body() body: RequestEmailChangeDto,
  ) {
    return this.accountService.requestEmailChange(
      req.user.userId,
      body.mail,
      body.currentPassword,
    );
  }

  @Delete('email')
  cancelEmailChange(@Req() req: AuthenticatedRequest) {
    return this.accountSecurity.cancelEmailChange(req.user.userId);
  }

  /** Public : le lien peut être ouvert sans session (autre appareil). */
  @Public()
  @Post('email/confirm')
  @HttpCode(200)
  @Throttle({ default: { limit: EMAIL_CONFIRM_LIMIT, ttl: HOUR_MS } })
  confirmEmailChange(@Body() body: ConfirmEmailChangeDto) {
    return this.accountSecurity.confirmEmailChange(body.token);
  }

  /** Ce que la suppression implique (associations à résoudre, missions à venir…). */
  @Get('deletion')
  deletionPreview(@Req() req: AuthenticatedRequest) {
    return this.accountService.deletionPreview(req.user.userId);
  }

  /**
   * Suppression (anonymisation) du compte connecté : mot de passe actuel + mot de confirmation.
   * La session est fermée (cookie effacé, refresh token révoqué).
   */
  @Delete('deletion')
  @Throttle({ default: { limit: DELETE_ACCOUNT_LIMIT, ttl: HOUR_MS } })
  async deleteAccount(
    @Req() req: AuthenticatedRequest,
    @Body() body: DeleteAccountDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.accountService.deleteOwnAccount(
      req.user.userId,
      body.currentPassword,
      { archiveOwnedOrganizations: body.archiveOwnedOrganizations },
    );
    response.clearCookie('refresh_token', { path: '/auth' });
    return result;
  }
}
