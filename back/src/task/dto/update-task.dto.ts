import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { task_type } from 'prisma/generated/prisma/enums';

/** Modification des informations d'une tâche ; `version` : verrou optimiste (409 si périmée). */
export class UpdateTaskDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(75)
  name?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(20000)
  description?: string;

  @IsOptional()
  @IsEnum(task_type)
  type?: task_type;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  skill_category?: string[];

  @IsInt()
  @Min(0)
  version: number;
}
