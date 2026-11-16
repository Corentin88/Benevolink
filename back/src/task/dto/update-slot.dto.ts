import { Type } from 'class-transformer';
import { IsDate, IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import { task_slot_status } from 'prisma/generated/prisma/enums';

/** Modification d'un créneau ; `version` : verrou optimiste du créneau (409 si périmée). */
export class UpdateSlotDto {
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  start?: Date;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  end?: Date;

  @IsOptional()
  @IsInt()
  @Min(1, { message: 'La capacité doit être d’au moins un bénévole' })
  @Max(10000)
  capacity?: number;

  /** Ouverture / fermeture manuelle ; l'annulation suit celle de l'événement */
  @IsOptional()
  @IsIn([task_slot_status.open, task_slot_status.closed])
  status?: task_slot_status;

  @IsInt()
  @Min(0)
  version: number;
}
