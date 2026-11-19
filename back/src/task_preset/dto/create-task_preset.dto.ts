import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { task_status, task_type } from 'prisma/generated/prisma/enums';

export class CreateTaskPresetDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(75)
  name: string;

  @IsEnum(task_status)
  status: task_status;

  @IsEnum(task_type)
  type: task_type;

  @IsInt()
  @Min(1)
  @Max(10000)
  number_of_volunteer: number;

  /** Description proposée (lot 6d.4) : copiée dans la mission, jamais rétroactive */
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;

  /** Catégorie de mission suggérée (lot 6b) : catégorie non archivée du catalogue */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  category?: string;

  /** Compétences suggérées : noms de compétences publiées du catalogue (facultatif) */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  skills?: string[];
}
