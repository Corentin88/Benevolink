import { Module } from '@nestjs/common';
import { TaskPresetService } from './task_preset.service';
import { TaskPresetController } from './task_preset.controller';

@Module({
  controllers: [TaskPresetController],
  providers: [TaskPresetService],
})
export class TaskPresetModule {}
