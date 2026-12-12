import {
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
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
import { CreateTaskDto } from './dto/create-task.dto';
import { UpdateTaskDto } from './dto/update-task.dto';
import { AddSlotDto } from './dto/add-slot.dto';
import { UpdateSlotDto } from './dto/update-slot.dto';
import { VersionQueryDto } from './dto/version-query.dto';

@Controller()
export class TaskController {
  constructor(
    private readonly taskService: TaskService,
    private readonly resourceAccess: ResourceAccessService,
  ) {}

  @Public({
    allowRoles: ['guest', user_role.admin, user_role.volunteer],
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

  // ------------------------------ Gestion (équipe de l'association) ------------------------------

  /** Nouvelle tâche avec ses créneaux. */
  @Roles(user_role.admin, user_role.volunteer)
  @Post('event/:eventId/tasks')
  createTask(
    @Req() req: AuthenticatedRequest,
    @Param('eventId', ParseIntPipe) eventId: number,
    @Body() dto: CreateTaskDto,
  ) {
    return this.taskService.createTask(eventId, dto, req.user);
  }

  @Roles(user_role.admin, user_role.volunteer)
  @Patch('task/:id')
  updateTask(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateTaskDto,
  ) {
    return this.taskService.updateTask(id, dto, req.user);
  }

  @Roles(user_role.admin, user_role.volunteer)
  @Delete('task/:id')
  deleteTask(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Query() query: VersionQueryDto,
  ) {
    return this.taskService.deleteTask(id, query.version, req.user);
  }

  @Roles(user_role.admin, user_role.volunteer)
  @Post('task/:id/slots')
  addSlot(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AddSlotDto,
  ) {
    return this.taskService.addSlot(id, dto, req.user);
  }

  @Roles(user_role.admin, user_role.volunteer)
  @Patch('task-slot/:id')
  updateSlot(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateSlotDto,
  ) {
    return this.taskService.updateSlot(id, dto, req.user);
  }

  @Roles(user_role.admin, user_role.volunteer)
  @Delete('task-slot/:id')
  deleteSlot(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Query() query: VersionQueryDto,
  ) {
    return this.taskService.deleteSlot(id, query.version, req.user);
  }
}
