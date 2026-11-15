import {
  IsArray,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';
import { task_status, task_type } from 'prisma/generated/prisma/enums';

export class CreateTaskPresetDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsEnum(task_status)
  status: task_status;

  @IsEnum(task_type)
  type: task_type;

  @IsInt()
  number_of_volunteer: number;

  @IsArray()
  @IsOptional()
  skill_category: string[];
}
