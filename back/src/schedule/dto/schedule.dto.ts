import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsDate,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/** Motif communiqué aux bénévoles concernés (obligatoire pour un report ou une annulation). */
class ReasonDto {
  @Transform(trim)
  @IsString()
  @MinLength(5, { message: 'Le motif doit contenir au moins 5 caractères' })
  @MaxLength(1000)
  reason: string;

  /** true : calcule les conséquences sans rien enregistrer (étape de confirmation du front) */
  @IsOptional()
  @IsBoolean()
  dryRun?: boolean;
}

/** Report d'un événement publié : `POST /event/:id/reschedule`. */
export class RescheduleEventDto extends ReasonDto {
  @Type(() => Date)
  @IsDate()
  start: Date;

  @Type(() => Date)
  @IsDate()
  end: Date;
}

/** Nouveaux horaires d'un créneau : `POST /task-slot/:id/reschedule`. */
export class RescheduleSlotDto extends ReasonDto {
  @Type(() => Date)
  @IsDate()
  start: Date;

  @Type(() => Date)
  @IsDate()
  end: Date;

  @IsInt()
  @Min(0)
  version: number;
}

/** Annulation d'un créneau : `POST /task-slot/:id/cancel`. */
export class CancelSlotDto extends ReasonDto {
  @IsInt()
  @Min(0)
  version: number;
}

/** Refus d'un nouvel horaire : commentaire facultatif transmis à l'organisateur. */
export class RefuseReconfirmationDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(255)
  note?: string;
}
