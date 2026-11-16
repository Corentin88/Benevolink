import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export const MAX_SKILLS = 30;
export const MAX_DOMAINS = 20;

export class SkillLevelDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  /** 1 (débutant) à 5 (expert). */
  @IsInt()
  @Min(1)
  @Max(5)
  level: number;
}

/** Remplace l'ensemble des compétences du profil (liste vide : aucune compétence). */
export class ReplaceSkillsDto {
  @IsArray()
  @ArrayMaxSize(MAX_SKILLS)
  @ValidateNested({ each: true })
  @Type(() => SkillLevelDto)
  skills: SkillLevelDto[];
}

/** Remplace l'ensemble des domaines d'intérêt (noms existants du catalogue). */
export class ReplaceDomainsDto {
  @IsArray()
  @ArrayMaxSize(MAX_DOMAINS)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  domains: string[];
}
