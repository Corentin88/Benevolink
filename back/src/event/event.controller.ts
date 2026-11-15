import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Req,
  Query,
  ParseIntPipe,
} from '@nestjs/common';
import { EventService } from './event.service';
import type {
  AuthenticatedRequest,
  OptionalAuthRequest,
} from 'src/auth/authenticated-request';
import { CreateEventDto } from './dto/create-event.dto';
import { UpdateEventDto } from './dto/update-event.dto';
import { Roles } from 'src/utils/decorators/roles.decorators';
import { user_role } from 'prisma/generated/prisma/enums';
import { Public } from 'src/utils/decorators/public-decorators';

@Controller('event')
export class EventController {
  constructor(private readonly eventService: EventService) {}

  @Roles(user_role.admin, user_role.organisator)
  @Post()
  async create(
    @Req() req: AuthenticatedRequest,
    @Body() createEventDto: CreateEventDto,
  ) {
    return this.eventService.create(createEventDto, req.user);
  }

  @Public({
    allowRoles: [
      'guest',
      user_role.admin,
      user_role.organisator,
      user_role.volunteer,
    ],
  })
  @Get('/homePage')
  findHomePage(@Req() req: OptionalAuthRequest) {
    const role = req.user?.role ?? 'guest';
    return this.eventService.findHomePage(role, req.user);
  }
  @Public({
    allowRoles: [
      'guest',
      user_role.admin,
      user_role.organisator,
      user_role.volunteer,
    ],
  })
  @Get('/map')
  findAllForMap() {
    return this.eventService.findAllForMap();
  }
  @Public({
    allowRoles: [
      'guest',
      user_role.admin,
      user_role.organisator,
      user_role.volunteer,
    ],
  })
  @Get()
  findAll(@Query('page', ParseIntPipe) page: number) {
    return this.eventService.findAll(page);
  }

  @Public({
    allowRoles: [
      'guest',
      user_role.admin,
      user_role.organisator,
      user_role.volunteer,
    ],
  })
  @Get(':id')
  findOne(
    @Req() req: OptionalAuthRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    // Brouillons visibles uniquement par un admin ou le gestionnaire de l'association
    return this.eventService.findOne(id, req.user);
  }

  @Roles(user_role.admin, user_role.organisator)
  @Patch(':id')
  update(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() updateEventDto: UpdateEventDto,
  ) {
    return this.eventService.update(id, updateEventDto, req.user);
  }

  // Suppression/annulation non implémentée : la route est néanmoins réservée au gestionnaire
  // de l'association (ou à un admin) avant de répondre 501.
  @Roles(user_role.admin, user_role.organisator)
  @Delete(':id')
  remove(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.eventService.remove(id, req.user);
  }
}
