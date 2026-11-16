import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional } from 'class-validator';
import { event_status } from 'prisma/generated/prisma/enums';

/** Filtres de la liste des événements gérés (`GET /event/managed`). */
export class ManagedEventsQueryDto {
  @IsOptional()
  @IsEnum(event_status)
  status?: event_status;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  organizationId?: number;
}
