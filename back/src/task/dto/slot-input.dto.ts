import { Type } from 'class-transformer';
import { IsDate, IsInt, Max, Min } from 'class-validator';

/** Créneau saisi : instants ISO (UTC), capacité strictement positive (BL-TASK-01). */
export class SlotInputDto {
  @Type(() => Date)
  @IsDate()
  start: Date;

  @Type(() => Date)
  @IsDate()
  end: Date;

  @IsInt()
  @Min(1, { message: 'La capacité doit être d’au moins un bénévole' })
  @Max(10000)
  capacity: number;
}
