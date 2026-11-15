import { PartialType } from '@nestjs/mapped-types';
import { CreateTaskPresetDto } from './create-task_preset.dto';

export class UpdateTaskPresetDto extends PartialType(CreateTaskPresetDto) {}
