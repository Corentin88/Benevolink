import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/** Candidature à un créneau : `POST /task-slot/:id/apply`. */
export class ApplyDto {
  /** true : rejoindre la liste d'attente si le créneau est complet */
  @IsOptional()
  @IsBoolean()
  waitlist?: boolean;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  message?: string;
}

/** Désistement d'une affectation : `POST /assignments/:id/withdraw`. */
export class WithdrawAssignmentDto {
  /** Motif (facultatif, examiné par l'organisateur si le désistement est tardif) */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  reason?: string;
}

/** Examen d'un désistement tardif par l'organisateur : `POST /withdrawals/:id/review`. */
export class ReviewWithdrawalDto {
  @IsBoolean()
  justified: boolean;

  /** Motif non justifié : une pénalité de karma est-elle applicable ? (règles futures) */
  @ValidateIf((o: ReviewWithdrawalDto) => o.justified === false)
  @IsBoolean()
  penaltyApplicable?: boolean;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  note?: string;
}

/** Proposition d'une place libérée : `POST /task-slot/:id/waitlist/offer`. */
export class OfferSeatDto {
  /** Candidature en liste d'attente visée ; absente : premier dans l'ordre d'attente */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  applicationId?: number;
}

/** Décision de l'équipe sur une candidature : `POST /applications/:id/decision`. */
export class DecideApplicationDto {
  @IsIn(['accept', 'deny'])
  decision: 'accept' | 'deny';

  /** Motif communiqué au bénévole (surtout en cas de refus) */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}
