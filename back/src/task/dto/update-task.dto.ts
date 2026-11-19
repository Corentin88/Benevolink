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

  /**
   * Catégorie de mission (lot 6b) : identifiant d'une catégorie non archivée du catalogue.
   * Indépendante des compétences ; obligatoire avant la publication de l'événement.
   */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  category?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  skills?: string[];

  @IsInt()
  @Min(0)
  version: number;
}
