import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { review_report_reason } from 'prisma/generated/prisma/enums';
import { REVIEW_TEXT_MAX } from '../review-rules';

/** Texte facultatif : espaces retirés, chaîne vide = absent. */
const trimmed = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() || undefined : value,
  );
/** Texte obligatoire : espaces retirés (une chaîne vide est refusée par IsNotEmpty). */
const trimmedRequired = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );

/** Note entière de 1 à 5. */
function Score(optional = false) {
  return function (target: object, key: string) {
    if (optional) IsOptional()(target, key);
    IsInt()(target, key);
    Min(1)(target, key);
    Max(5)(target, key);
  };
}

class CommentDto {
  @IsOptional()
  @trimmed()
  @IsString()
  @MaxLength(REVIEW_TEXT_MAX)
  comment?: string;
}

/** Évaluation du bénévole par l'association (BL-EVAL-01). */
export class VolunteerReviewDto extends CommentDto {
  @Score() punctuality: number;
  @Score() communication: number;
  @Score() commitment: number;
}

/** Évaluation de l'association par le bénévole (BL-EVAL-03). */
export class OrganizationReviewDto extends CommentDto {
  @Score() organization: number;
  @Score() welcome: number;
  @Score() communication: number;
}

/**
 * Modification avant révélation : les trois critères du sens de l'évaluation sont attendus
 * (contrôlé par le service), commentaire absent = supprimé. `version` : verrou optimiste.
 */
export class UpdateReviewDto extends CommentDto {
  @IsInt()
  @Min(1)
  version: number;

  @Score(true) punctuality?: number;
  @Score(true) communication?: number;
  @Score(true) commitment?: number;
  @Score(true) organization?: number;
  @Score(true) welcome?: number;
}

/** Droit de réponse ; `version` exigée pour modifier une réponse existante. */
export class ReviewResponseDto {
  @trimmedRequired()
  @IsString()
  @IsNotEmpty()
  @MaxLength(REVIEW_TEXT_MAX)
  body: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  version?: number;
}

export class ReviewReportDto {
  @IsIn(Object.values(review_report_reason))
  reason: review_report_reason;

  @IsOptional()
  @trimmed()
  @IsString()
  @MaxLength(REVIEW_TEXT_MAX)
  explanation?: string;
}

export class ModerationDto {
  @IsIn(['hide', 'restore'])
  action: 'hide' | 'restore';

  @trimmedRequired()
  @IsString()
  @IsNotEmpty()
  @MaxLength(REVIEW_TEXT_MAX)
  reason: string;
}

export class ReportDecisionDto {
  /** reject : signalement rejeté ; uphold : retenu, contenu visé masqué */
  @IsIn(['reject', 'uphold'])
  decision: 'reject' | 'uphold';

  @trimmedRequired()
  @IsString()
  @IsNotEmpty()
  @MaxLength(REVIEW_TEXT_MAX)
  note: string;
}

export class ReviewListQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  cursor?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}

/** Suivi de modération associatif (lot 6e) : une liste paginée par curseur, ou les deux. */
export class OrganizationModerationQueryDto extends ReviewListQueryDto {
  @IsOptional()
  @IsIn(['reports', 'decisions'])
  kind?: 'reports' | 'decisions';
}

export class ReportListQueryDto extends ReviewListQueryDto {
  /** `all` : tous les états (6d.4) ; défaut : dossiers en attente */
  @IsOptional()
  @IsIn(['open', 'rejected', 'upheld', 'all'])
  status?: 'open' | 'rejected' | 'upheld' | 'all';

  /** review : contestation d'une évaluation ; response : signalement d'une réponse (6d.4) */
  @IsOptional()
  @IsIn(['review', 'response'])
  target?: 'review' | 'response';
}
