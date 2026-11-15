import { Controller, Get, Post, Body, Patch, Param, Delete, Query, Req } from '@nestjs/common';
import { TaskService } from './task.service';
import { CreateTaskDto } from './dto/create-task.dto';
import { UpdateTaskDto } from './dto/update-task.dto';
import { Roles } from 'src/utils/decorators/roles.decorators';
import { user_role } from 'prisma/generated/prisma/enums';
import { Public } from 'src/utils/decorators/public-decorators';

@Controller()
export class TaskController {
  constructor(private readonly taskService: TaskService) { }

  // @Post()
  // create(@Body() createTaskDto: CreateTaskDto) {
  //   return this.taskService.create(createTaskDto);
  // }

  @Public({ allowRoles: ['guest', user_role.admin, user_role.organisator, user_role.volunteer] })
  @Get('/Task/Event/:eventId/user/')
  findAllTaskOneEventOneUser(@Req() req, @Param('eventId') eventId: string ) {
    const userId  = req.user?.userId ?? 0;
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

  @Get('task/:id')
  findOne(@Param('id') id: string) {
    return this.taskService.findOne(+id);
  }

  @Get("/Task/event/:eventId")
  findAllTaskOneEvent(@Param('eventId') eventId: string){
    return this.taskService.findAllTaskOneEvent(+eventId);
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
