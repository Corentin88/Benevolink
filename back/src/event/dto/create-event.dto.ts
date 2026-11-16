import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDate,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsTimeZone,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { CreateAddressDto } from 'src/address/dto/create-address.dto';
import { CreateMediaAssociationDto } from 'src/media_association/dto/create-media_association.dto';
import { CreateTaskDto } from 'src/task/dto/create-task.dto';

/**
 * Création d'un événement : toujours en brouillon (BL-EVT-02). La publication est une action
 * explicite (`POST /event/:id/publish`) qui vérifie les champs obligatoires.
 */
export class CreateEventDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  name?: string;

  // Le lieu est obligatoire dès le brouillon : un événement est toujours rattaché à une adresse
  @IsNotEmpty()
  @ValidateNested()
  @Type(() => CreateAddressDto)
  address: CreateAddressDto;

  @IsOptional()
  @IsString()
  @MaxLength(20000)
  description?: string;

  @IsOptional()
  @IsInt()
  organization_id?: number;

  @IsOptional()
  @IsDate()
  @Type(() => Date)
  StartDate?: Date;

  @IsOptional()
  @IsDate()
  @Type(() => Date)
  EndDate?: Date;

  /** Fuseau IANA de l'événement (BL-EVT-07), Europe/Paris par défaut */
  @IsOptional()
  @IsTimeZone()
  timezone?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  Domain?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => CreateMediaAssociationDto)
  Images?: CreateMediaAssociationDto[];

  // Validation imbriquée obligatoire : sans elle, les objets bruts étaient transmis tels quels
  // à Prisma (écritures imbriquées arbitraires, ex. task_assign).
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateTaskDto)
  Tasks?: CreateTaskDto[];
}
