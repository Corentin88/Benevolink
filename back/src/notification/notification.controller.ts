import {
  Controller,
  Get,
  HttpCode,
  Body,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { user_role } from 'prisma/generated/prisma/enums';
import type { AuthenticatedRequest } from 'src/auth/authenticated-request';
import { Roles } from 'src/utils/decorators/roles.decorators';
import { ListNotificationsQueryDto } from './dto/list-notifications.dto';
import { UpdateNotificationPreferencesDto } from './dto/update-preferences.dto';
import { NotificationService } from './notification.service';

/** Notifications du compte connecté uniquement (lot 5a). */
@Controller('notifications')
@Roles(user_role.admin, user_role.volunteer)
export class NotificationController {
  constructor(private readonly notifications: NotificationService) {}

  @Get()
  list(
    @Req() req: AuthenticatedRequest,
    @Query() query: ListNotificationsQueryDto,
  ) {
    return this.notifications.list(req.user, query);
  }

  /** Interrogé périodiquement par la cloche (léger : un comptage indexé). */
  @Get('unread-count')
  async unreadCount(@Req() req: AuthenticatedRequest) {
    return { unread: await this.notifications.unreadCount(req.user) };
  }

  /** Préférences facultatives du compte connecté (lot 5c). */
  @Get('preferences')
  preferences(@Req() req: AuthenticatedRequest) {
    return this.notifications.getPreferences(req.user);
  }

  @Patch('preferences')
  updatePreferences(
    @Req() req: AuthenticatedRequest,
    @Body() body: UpdateNotificationPreferencesDto,
  ) {
    return this.notifications.updatePreferences(req.user, body);
  }

  @Post('read-all')
  @HttpCode(200)
  markAllRead(@Req() req: AuthenticatedRequest) {
    return this.notifications.markAllRead(req.user);
  }

  @Post(':id/read')
  @HttpCode(200)
  markRead(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.notifications.markRead(id, req.user);
  }
}
