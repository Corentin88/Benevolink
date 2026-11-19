import {
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

export class CreateSkillCategoryDto {
  /** Identifiant stable (jamais renommé) */
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  @Matches(/^[^<>]*$/, { message: 'Aucune balise autorisée.' })
  name: string;

  /** Libellé d'affichage facultatif (sinon l'identifiant) */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Matches(/^[^<>]*$/, { message: 'Aucune balise autorisée.' })
  label?: string;
}
