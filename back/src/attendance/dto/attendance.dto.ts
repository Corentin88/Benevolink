import { Transform } from 'class-transformer';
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

/** Pointage d'une affectation : `POST /assignments/:id/attendance`. */
export class RecordAttendanceDto {
  @IsIn(['present', 'partial', 'absent'])
  outcome: 'present' | 'partial' | 'absent';

  /** Absence : à examiner, justifiée ou injustifiée */
  @ValidateIf((o: RecordAttendanceDto) => o.outcome === 'absent')
  @IsIn(['pending', 'justified', 'unjustified'])
  absenceStatus?: 'pending' | 'justified' | 'unjustified';

  /** Départ anticipé : minutes réellement effectuées */
  @ValidateIf((o: RecordAttendanceDto) => o.outcome === 'partial')
  @IsInt()
  @Min(1)
  minutesWorked?: number;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  note?: string;

  /**
   * Départ anticipé d'un remplaçant tardif : décision explicite sur le bonus (true : départ
   * justifié, bonus retenu ; false : départ non justifié ou bonus refusé). Ignoré sinon.
   */
  @ValidateIf((o: RecordAttendanceDto) => o.replacementBonus !== undefined)
  @IsBoolean()
  replacementBonus?: boolean;

  /** Pointage en vigueur connu du client (null : aucun) — protège les corrections simultanées */
  @ValidateIf((o: RecordAttendanceDto) => o.expectedRecordId !== null)
  @IsInt()
  expectedRecordId: number | null;

  /** Correction d'un pointage existant : motif obligatoire */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  correctionReason?: string;
}

/** Demande du bénévole : `POST /assignments/:id/attendance-claims`. */
export class CreateClaimDto {
  @IsIn(['justification', 'correction'])
  kind: 'justification' | 'correction';

  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  message: string;
}

/** Traitement d'une demande par l'équipe : `POST /attendance-claims/:id/resolve`. */
export class ResolveClaimDto {
  @IsBoolean()
  accepted: boolean;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  note?: string;
}
