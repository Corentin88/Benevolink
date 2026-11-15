import {
  Controller,
  Get,
  Body,
  Param,
  Req,
  ParseIntPipe,
  NotFoundException,
} from '@nestjs/common';
import { ResourceAccessService } from 'src/auth/access/resource-access.service';
import { TaskService } from './task.service';
import type {
  AuthenticatedRequest,
  OptionalAuthRequest,
} from 'src/auth/authenticated-request';
import { Roles } from 'src/utils/decorators/roles.decorators';
import { user_role } from 'prisma/generated/prisma/enums';
import { Public } from 'src/utils/decorators/public-decorators';

@Controller()
export class TaskController {
  constructor(
    private readonly taskService: TaskService,
    private readonly resourceAccess: ResourceAccessService,
  ) {}

  // @Post()
  // create(@Body() createTaskDto: CreateTaskDto) {
  //   return this.taskService.create(createTaskDto);
  // }

  @Public({
    allowRoles: [
      'guest',
      user_role.admin,
      user_role.organisator,
      user_role.volunteer,
    ],
  })
  @Get('/Task/Event/:eventId/user/')
  findAllTaskOneEventOneUser(
    @Req() req: OptionalAuthRequest,
    @Param('eventId') eventId: string,
  ) {
    const userId = req.user?.userId ?? 0;
    return this.taskService.findEventUserTask(userId, +eventId);
  }

  @Roles(user_role.admin)
  @Get('admin/Task/listActive')
  findAllActiveTask() {
    return this.taskService.findAllActiveTask();
  }

  @Roles(user_role.admin)
  @Get('admin/Task/list')
  findAll() {
    return this.taskService.findAll();
  }

  // Les tâches d'un brouillon ne sont visibles que par un admin ou le gestionnaire de l'association
  @Get('task/:id')
  async findOne(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    const task = await this.taskService.findOne(id);
    if (!task) throw new NotFoundException('Task not found');
    await this.resourceAccess.assertCanViewEvent(task.event_id, req.user);
    return task;
  }

  @Get('/Task/event/:eventId')
  async findAllTaskOneEvent(
    @Req() req: AuthenticatedRequest,
    @Param('eventId', ParseIntPipe) eventId: number,
  ) {
    await this.resourceAccess.assertCanViewEvent(eventId, req.user);
    return this.taskService.findAllTaskOneEvent(eventId);
  }

  // @Patch(':id')
  // update(@Param('id') id: string, @Body() updateTaskDto: UpdateTaskDto) {
  //   return this.taskService.update(+id, updateTaskDto);
  // }

  // @Delete(':id')
  // remove(@Param('id') id: string) {
  //   return this.taskService.remove(+id);
  // }
}
