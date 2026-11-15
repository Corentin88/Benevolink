import { Controller, Get, Post, Body, Patch, Param, Delete, Req, Query, ParseIntPipe } from '@nestjs/common';
import { EventService } from './event.service';
import { CreateEventDto } from './dto/create-event.dto';
import { UpdateEventDto } from './dto/update-event.dto';
import { Roles } from 'src/utils/decorators/roles.decorators';
import { user_role } from 'prisma/generated/prisma/enums';
import { Public } from 'src/utils/decorators/public-decorators';

@Controller('event')
export class EventController {
  constructor(private readonly eventService: EventService) { }

  @Roles(user_role.admin, user_role.organisator)
  @Post()
  async create(@Body() createEventDto: CreateEventDto) {
    return this.eventService.create(createEventDto);
  }

  @Public({ allowRoles: ['guest', user_role.admin, user_role.organisator, user_role.volunteer] })
  @Get("/homePage")
  findHomePage(@Req() req) {
    const role = req.user?.role ?? "guest";
    return this.eventService.findHomePage(role, req.user)
  }
  @Public({ allowRoles: ['guest', user_role.admin, user_role.organisator, user_role.volunteer] })
  @Get("/map")
  findAllForMap() {
    return this.eventService.findAllForMap();
  }
  @Public({ allowRoles: ['guest', user_role.admin, user_role.organisator, user_role.volunteer] })
  @Get()
  findAll(@Query('page', ParseIntPipe) page: number) {
    return this.eventService.findAll(page);
  }

  @Public({ allowRoles: ['guest', user_role.admin, user_role.organisator, user_role.volunteer] })
  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.eventService.findOne(+id);
  }

  @Patch(':id')
  update(@Req() req ,@Param('id') id: string, @Body() updateEventDto: UpdateEventDto) {
    const userId = req.user?.userId ?? 0;
    return this.eventService.update(+id, updateEventDto, userId);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.eventService.remove(+id);
  }
}
