import {
  Body,
  Controller,
  Get,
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
import { BadgeAdminService } from './badge-admin.service';
import {
  BadgeListQueryDto,
  BadgeStatusDto,
  CreateBadgeDto,
  UpdateBadgeDto,
} from './dto/badge-admin.dto';

/** Administration du catalogue des badges et barèmes en lecture (lot 6d.4) : admins seuls. */
@Roles(user_role.admin)
@Controller('admin')
export class BadgeAdminController {
  constructor(private readonly admin: BadgeAdminService) {}

  @Get('reputation/settings')
  settings() {
    return this.admin.settings();
  }

  @Get('badges')
  list(@Query() query: BadgeListQueryDto) {
    return this.admin.list(query);
  }

  @Get('badges/:id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.admin.findOne(id);
  }

  @Post('badges')
  create(@Req() req: AuthenticatedRequest, @Body() dto: CreateBadgeDto) {
    return this.admin.create(dto, req.user);
  }

  @Patch('badges/:id')
  update(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateBadgeDto,
  ) {
    return this.admin.update(id, dto, req.user);
  }

  @Post('badges/:id/archive')
  archive(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: BadgeStatusDto,
  ) {
    return this.admin.archive(id, dto.version, req.user);
  }

  @Post('badges/:id/reactivate')
  reactivate(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: BadgeStatusDto,
  ) {
    return this.admin.reactivate(id, dto.version, req.user);
  }
}
