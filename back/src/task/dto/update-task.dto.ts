import { PartialType } from '@nestjs/mapped-types';
import { CreateTaskDto } from './create-task.dto';
import { IsArray, IsInt, IsOptional } from 'class-validator';

export class UpdateTaskDto extends PartialType(CreateTaskDto) {
  @IsOptional()
  @IsInt()
  id?: number;

  @IsOptional()
  @IsArray()
  task_assign?: unknown[];

  @IsOptional()
  _count: { task_assign: number };
}
