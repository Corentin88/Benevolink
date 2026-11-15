import { Injectable } from '@nestjs/common';
import { CreateTaskDto } from './dto/create-task.dto';
import { UpdateTaskDto } from './dto/update-task.dto';
import { PrismaService } from 'prisma/prisma.service';

@Injectable()
export class TaskService {
  constructor(private prismaService: PrismaService) {}

  create(_createTaskDto: CreateTaskDto) {
    return 'This action adds a new task';
  }

  async findAll() {
    return this.prismaService.task.findMany();
  }

  async findAllActiveTask() {
    return this.prismaService.task.findMany({
      where: {
        status: {
          in: ['in_progress'],
        },
      },
    });
  }

  async findEventUserTask(userId: number, eventId: number) {
    if (userId === undefined || userId === 0) {
      return [];
    }
    return this.prismaService.task.findMany({
      where: {
        event_id: eventId,
        task_assign: {
          some: {
            user_id: userId,
          },
        },
      },
      include: {
        task_skill_category: {
          omit: {
            task_id: true,
          },
        },
      },
    });
  }

  async findOne(id: number) {
    return this.prismaService.task.findUnique({
      where: { id },
    });
  }

  async findAllTaskOneEvent(eventId: number) {
    return this.prismaService.task.findMany({
      where: {
        event_id: eventId,
      },
      include: {
        task_skill_category: {
          omit: {
            task_id: true,
          },
        },
      },
    });
  }

  update(id: number, _updateTaskDto: UpdateTaskDto) {
    return `This action updates a #${id} task`;
  }

  remove(id: number) {
    return `This action removes a #${id} task`;
  }
}
