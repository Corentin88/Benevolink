import { Module } from '@nestjs/common';
import { TaskService } from './task.service';
import { TaskController } from './task.controller';
import { ResourceAccessModule } from 'src/auth/access/resource-access.module';

@Module({
  imports: [ResourceAccessModule],
  controllers: [TaskController],
  providers: [TaskService],
  exports: [TaskService],
})
export class TaskModule {}
