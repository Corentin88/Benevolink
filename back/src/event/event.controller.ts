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
  HttpCode,
} from '@nestjs/common';
import { EventService } from './event.service';
import type {
  AuthenticatedRequest,
  OptionalAuthRequest,
} from 'src/auth/authenticated-request';
import { CreateEventDto } from './dto/create-event.dto';
import { UpdateEventDto } from './dto/update-event.dto';
import { CancelEventDto } from './dto/cancel-event.dto';
import { ManagedEventsQueryDto } from './dto/managed-events-query.dto';
import { Roles } from 'src/utils/decorators/roles.decorators';
import { user_role } from 'prisma/generated/prisma/enums';
import { Public } from 'src/utils/decorators/public-decorators';

@Controller('event')
export class EventController {
  constructor(private readonly eventService: EventService) {}

  @Roles(user_role.admin, user_role.volunteer)
  @Post()
  async create(
    @Req() req: AuthenticatedRequest,
    @Body() createEventDto: CreateEventDto,
  ) {
    return this.eventService.create(createEventDto, req.user);
  }

  @Public({
    allowRoles: ['guest', user_role.admin, user_role.volunteer],
  })
  @Get('/homePage')
  findHomePage(@Req() req: OptionalAuthRequest) {
    const role = req.user?.role ?? 'guest';
    return this.eventService.findHomePage(role, req.user);
  }
  @Public({
    allowRoles: ['guest', user_role.admin, user_role.volunteer],
  })
  @Get('/map')
  findAllForMap() {
    return this.eventService.findAllForMap();
  }
  @Public({
    allowRoles: ['guest', user_role.admin, user_role.volunteer],
  })
  @Get()
  findAll(@Query('page', ParseIntPipe) page: number) {
    return this.eventService.findAll(page);
  }

  /** Événements des associations possédées ou gérées, tous statuts (« Mes événements »). */
  @Roles(user_role.admin, user_role.volunteer)
  @Get('managed')
  findManaged(
    @Req() req: AuthenticatedRequest,
    @Query() query: ManagedEventsQueryDto,
  ) {
    return this.eventService.findManaged(req.user, query);
  }

  @Public({
    allowRoles: ['guest', user_role.admin, user_role.volunteer],
  })
  @Get(':id')
  findOne(
    @Req() req: OptionalAuthRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    // Brouillons visibles uniquement par un admin ou le gestionnaire de l'association
    return this.eventService.findOne(id, req.user);
  }

  @Roles(user_role.admin, user_role.volunteer)
  @Patch(':id')
  update(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() updateEventDto: UpdateEventDto,
  ) {
    return this.eventService.update(id, updateEventDto, req.user);
  }

  /** Publication manuelle d'un brouillon complet (BL-EVT-02). */
  @Roles(user_role.admin, user_role.volunteer)
  @Post(':id/publish')
  @HttpCode(200)
  publish(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.eventService.publish(id, req.user);
  }

  /** Annulation avec motif obligatoire (BL-EVT-04). */
  @Roles(user_role.admin, user_role.volunteer)
  @Post(':id/cancel')
  @HttpCode(200)
  cancel(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: CancelEventDto,
  ) {
    return this.eventService.cancel(id, body.reason, req.user);
  }

  /** Clôture manuelle, uniquement après l'heure de fin prévue (BL-EVT-05). */
  @Roles(user_role.admin, user_role.volunteer)
  @Post(':id/close')
  @HttpCode(200)
  close(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.eventService.close(id, req.user);
  }

  /** Suppression d'un brouillon sans inscription ; un événement publié s'annule. */
  @Roles(user_role.admin, user_role.volunteer)
  @Delete(':id')
  remove(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.eventService.remove(id, req.user);
  }
}
