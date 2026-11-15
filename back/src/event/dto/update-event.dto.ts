import { PartialType } from '@nestjs/mapped-types';
import type { Type as ClassType } from '@nestjs/common';
import { CreateEventDto } from './create-event.dto';
import { IsEnum, IsInt, ValidateNested } from 'class-validator';
import { event_status } from 'prisma/generated/prisma/enums';
import { UpdateAddressDto } from 'src/address/dto/update-address.dto';
import { Type } from 'class-transformer';
import { UpdateTaskDto } from 'src/task/dto/update-task.dto';

// `Tasks` est redéfini ci-dessous avec UpdateTaskDto : on l'exclut du type de base (côté TypeScript
// uniquement, la classe générée par PartialType et ses validateurs restent inchangés).
const UpdateEventBase = PartialType(CreateEventDto) as ClassType<
  Omit<Partial<CreateEventDto>, 'Tasks'>
>;

export class UpdateEventDto extends UpdateEventBase {
  @IsInt()
  id: number;

  @IsInt()
  address_id: number;

  @IsEnum(event_status)
  status: event_status;

  @ValidateNested({ each: true })
  @Type(() => UpdateAddressDto)
  address: UpdateAddressDto;

  @ValidateNested({ each: true })
  @Type(() => UpdateTaskDto)
  Tasks: UpdateTaskDto[];
}
