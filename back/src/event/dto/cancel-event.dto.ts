import { Transform } from 'class-transformer';
import { IsString, MaxLength, MinLength } from 'class-validator';

/** Annulation d'un événement : motif obligatoire (BL-EVT-04). */
export class CancelEventDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(5, {
    message: "Le motif d'annulation doit contenir au moins 5 caractères",
  })
  @MaxLength(1000)
  reason: string;
}
