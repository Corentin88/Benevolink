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
  IsObject,
} from 'class-validator';
import { CreateAddressDto } from 'src/address/dto/create-address.dto';

/**
 * Création d'un événement : toujours en brouillon (BL-EVT-02). La publication est une action
 * explicite (`POST /event/:id/publish`) qui vérifie les champs obligatoires. Les tâches et
 * créneaux se gèrent par leurs routes dédiées (`POST /event/:eventId/tasks`…).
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

  // Lot 8 : plus d'images par URL externe (champ `Images` retiré : refusé par la validation,
  // 400). Les photos passent par la galerie analysée (`POST /event/:id/media`) ; les anciennes
  // images déjà enregistrées sont conservées telles quelles et ne sont plus modifiables ici.

  /** Lot 8 : informations pratiques facultatives (validées par `sanitizePractical`) ; null efface */
  @IsOptional()
  @IsObject()
  practicalInfo?: Record<string, unknown> | null;
}
