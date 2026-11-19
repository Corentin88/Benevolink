import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

/**
 * Modification d'une catégorie (6d.4) : libellé d'affichage (null ou vide = identifiant) et/ou
 * archivage. L'identifiant `name` est stable. `version` : verrou optimiste.
 */
export class UpdateSkillCategoryDto {
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(100)
  @Matches(/^[^<>]*$/, { message: 'Aucune balise autorisée.' })
  label?: string | null;

  @IsOptional()
  @IsBoolean()
  archived?: boolean;

  @IsInt()
  @Min(1)
  version: number;
}
