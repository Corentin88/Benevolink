import { IsInt, Min } from 'class-validator';
import { SlotInputDto } from './slot-input.dto';

/** Ajout d'un créneau ; `version` : version courante de la tâche (verrou optimiste). */
export class AddSlotDto extends SlotInputDto {
  @IsInt()
  @Min(0)
  version: number;
}
