import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import { TaskPresetService } from './task_preset.service';
import { task, user_role } from 'prisma/generated/prisma/client';
import { CreateTaskPresetDto } from './dto/create-task_preset.dto';
import { UpdateTaskPresetDto } from './dto/update-task_preset.dto';
import { Roles } from 'src/utils/decorators/roles.decorators';

@Controller('task-preset')
export class TaskPresetController {
  constructor(private readonly taskPresetService: TaskPresetService) { }

  @Roles(user_role.admin, user_role.organisator)
  @Get("task-preset")
  async findall() {
    return this.taskPresetService.findAll();
  }

  @Get('task-preset/:id')
  async findOne(@Param('id') id: string) {
    return this.taskPresetService.findOne(+id);
  }

  @Roles(user_role.admin)
  @Post('admin/create-TaskPreset')
  async create(@Body() createTaskPreset: CreateTaskPresetDto) {
    const adminRole = user_role.admin;
    if (adminRole !== user_role.admin) {
      throw new Error('Unauthorized');
    }
    return this.taskPresetService.create(createTaskPreset);
  }

  @Roles(user_role.admin)
  @Delete('admin/delete-TaskPreset/:id')
  async remove(@Param('id') id: string) {
    return this.taskPresetService.remove(+id);
  }
}
