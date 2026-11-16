import { PartialType } from '@nestjs/mapped-types';
import type { Type as ClassType } from '@nestjs/common';
import { CreateEventDto } from './create-event.dto';
import { IsArray, IsOptional, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { UpdateTaskDto } from 'src/task/dto/update-task.dto';

// `Tasks` est redéfini ci-dessous avec UpdateTaskDto : on l'exclut du type de base (côté TypeScript
// uniquement, la classe générée par PartialType et ses validateurs restent inchangés).
const UpdateEventBase = PartialType(CreateEventDto) as ClassType<
  Omit<Partial<CreateEventDto>, 'Tasks'>
>;

/**
 * Modification d'un événement. Le statut n'est jamais modifiable ici : il évolue uniquement
 * par les actions dédiées (publication, annulation, clôture) ou automatiquement (début / fin).
 */
export class UpdateEventDto extends UpdateEventBase {
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => UpdateTaskDto)
  Tasks?: UpdateTaskDto[];
}
