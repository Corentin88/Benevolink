import { Transform, Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  badge_beneficiary,
  badge_criterion,
  badge_family,
  badge_tier,
} from 'prisma/generated/prisma/enums';

const trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );

/** Texte brut : aucune balise (le front l'affiche en texte, jamais en HTML). */
const NO_MARKUP = /^[^<>]*$/;

class BadgeTextDto {
  @trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  @Matches(NO_MARKUP, { message: 'Le nom ne peut pas contenir de balise.' })
  name: string;

  @trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  @Matches(NO_MARKUP, {
    message: 'La description ne peut pas contenir de balise.',
  })
  description: string;

  /** Icône d'un ensemble fermé (`BADGE_ICONS`), contrôlé par le service */
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  icon: string;
}

/** Création : conditions d'un ensemble FERMÉ (famille → critères, référence), validées en service. */
export class CreateBadgeDto extends BadgeTextDto {
  @IsEnum(badge_family)
  family: badge_family;

  @IsEnum(badge_criterion)
  criterion: badge_criterion;

  /** Catégorie de mission ou domaine, selon la famille ; absent pour un badge général */
  @IsOptional()
  @trim()
  @IsString()
  @MaxLength(100)
  refKey?: string;

  @IsInt()
  @Min(1)
  @Max(10000)
  threshold: number;

  @IsOptional()
  @IsEnum(badge_tier)
  tier?: badge_tier;

  /** Nouvelle version d'un badge : l'ancienne définition est archivée dans la même opération */
  @IsOptional()
  @IsInt()
  @Min(1)
  replacesId?: number;

  /** Version attendue de la définition remplacée (verrou optimiste) */
  @IsOptional()
  @IsInt()
  @Min(1)
  replacesVersion?: number;
}

/** Modification des seuls textes et icône : les conditions sont figées (sens historique). */
export class UpdateBadgeDto extends BadgeTextDto {
  @IsInt()
  @Min(1)
  version: number;
}

export class BadgeStatusDto {
  @IsInt()
  @Min(1)
  version: number;
}

export class BadgeListQueryDto {
  @IsOptional()
  @trim()
  @IsString()
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @IsEnum(badge_beneficiary)
  beneficiary?: badge_beneficiary;

  @IsOptional()
  @IsEnum(badge_family)
  family?: badge_family;

  @IsOptional()
  @IsIn(['active', 'archived'])
  status?: 'active' | 'archived';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
