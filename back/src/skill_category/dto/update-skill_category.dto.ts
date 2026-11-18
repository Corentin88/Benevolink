import { IsBoolean } from 'class-validator';

/** Seule modification d'une catégorie : archivage (l'identifiant `name` est stable). */
export class UpdateSkillCategoryDto {
  @IsBoolean()
  archived: boolean;
}
