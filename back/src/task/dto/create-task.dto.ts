import { CreateAddressDto } from 'src/address/dto/create-address.dto';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
  IsObject,
} from 'class-validator';
import { task_type } from 'prisma/generated/prisma/enums';
import { SlotInputDto } from './slot-input.dto';

/**
 * Création d'une tâche avec ses créneaux (`POST /event/:eventId/tasks`). Le statut, la période
 * et le nombre de bénévoles de la tâche sont dérivés côté serveur, jamais fournis par le client.
 */
export class CreateTaskDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(75)
  name: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(20000)
  description: string;

  @IsEnum(task_type)
  type: task_type;

  /**
   * Catégorie de mission (lot 6b) : identifiant d'une catégorie non archivée du catalogue.
   * Indépendante des compétences ; obligatoire avant la publication de l'événement.
   */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  category?: string;

  /** Compétences recherchées : noms de compétences publiées du catalogue (facultatif) */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  skills?: string[];

  @IsArray()
  @ArrayMinSize(1, { message: 'Ajoutez au moins un créneau' })
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => SlotInputDto)
  slots: SlotInputDto[];

  /** Lot 8 : informations pratiques propres à la mission (priment sur celles de l'événement) */
  @IsOptional()
  @IsObject()
  practicalInfo?: Record<string, unknown> | null;

  /** Lot 8 : adresse spécifique facultative ; null = adresse de l'événement */
  @IsOptional()
  @ValidateNested()
  @Type(() => CreateAddressDto)
  address?: CreateAddressDto | null;
}
