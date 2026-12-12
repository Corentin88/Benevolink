import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import type { AuthenticatedRequest } from 'src/auth/authenticated-request';
import { UpdateTaskPresetDto } from './dto/update-task_preset.dto';
import { TaskPresetService } from './task_preset.service';
import { user_role } from 'prisma/generated/prisma/client';
import { CreateTaskPresetDto } from './dto/create-task_preset.dto';
import { Roles } from 'src/utils/decorators/roles.decorators';

@Controller('task-preset')
export class TaskPresetController {
  constructor(private readonly taskPresetService: TaskPresetService) {}

  @Roles(user_role.admin, user_role.volunteer)
  @Get('task-preset')
  async findall() {
    return this.taskPresetService.findAll();
  }

  @Roles(user_role.admin, user_role.volunteer)
  @Get('task-preset/:id')
  async findOne(@Param('id', ParseIntPipe) id: number) {
    return this.taskPresetService.findOne(id);
  }

  @Roles(user_role.admin)
  @Get('admin/task-presets')
  async adminList() {
    return this.taskPresetService.adminList();
  }

  @Roles(user_role.admin)
  @Get('admin/task-presets/:id/history')
  async history(@Param('id', ParseIntPipe) id: number) {
    return this.taskPresetService.history(id);
  }

  @Roles(user_role.admin)
  @Post('admin/create-TaskPreset')
  async create(
    @Req() req: AuthenticatedRequest,
    @Body() createTaskPreset: CreateTaskPresetDto,
  ) {
    return this.taskPresetService.create(createTaskPreset, req.user);
  }

  /** Modification ou archivage (lot 6d.4), verrou optimiste `version`. */
  @Roles(user_role.admin)
  @Patch('admin/update-TaskPreset/:id')
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateTaskPresetDto,
  ) {
    return this.taskPresetService.update(id, dto, req.user);
  }

  @Roles(user_role.admin)
  @Delete('admin/delete-TaskPreset/:id')
  async remove(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.taskPresetService.remove(id, req.user);
  }
}
