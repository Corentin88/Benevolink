import { PartialType } from '@nestjs/mapped-types';
import { IsBoolean, IsInt, IsOptional, Min } from 'class-validator';
import { CreateTaskPresetDto } from './create-task_preset.dto';

/**
 * Modification d'un modèle (lot 6d.4) : champs du modèle, archivage, verrou optimiste. Les
 * missions déjà créées depuis le modèle n'en dépendent pas (copie à la création).
 * `category: null` retire la catégorie suggérée.
 */
export class UpdateTaskPresetDto extends PartialType(CreateTaskPresetDto) {
  @IsOptional()
  @IsBoolean()
  archived?: boolean;

  @IsInt()
  @Min(1)
  version: number;
}
