import {
  IsString,
  IsBoolean,
  IsNotEmpty,
  IsArray,
  ArrayNotEmpty,
  IsOptional,
  IsUrl,
  IsInt,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { PartialType } from '@nestjs/mapped-types';
import { CreateClubAddressDto } from 'src/address/dto/create-club-address.dto';

/** Adresse modifiable d'une association : l'id renvoyé par le frontend est accepté mais ignoré. */
export class UpdateClubAddressDto extends PartialType(CreateClubAddressDto) {
  @IsOptional()
  @IsInt()
  id?: number;
}

export class UpdateClubDto {
  @IsString()
  @IsNotEmpty()
  @IsOptional()
  name: string;

  @IsString()
  @IsNotEmpty()
  @IsOptional()
  description: string;

  /**
   * @deprecated Remplacé par `organization.status` (jalon 2a). Encore accepté pour
   * compatibilité avec le front actuel, mais ignoré par le service.
   */
  @IsBoolean()
  @IsOptional()
  is_public?: boolean;

  @IsArray()
  @ArrayNotEmpty()
  @IsOptional()
  @IsString({ each: true })
  domains: string[];

  // Validation imbriquée : sans elle, l'objet brut était transmis à Prisma (address.update)
  @IsOptional()
  @ValidateNested()
  @Type(() => UpdateClubAddressDto)
  address: UpdateClubAddressDto;

  @IsNotEmpty()
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @IsOptional()
  @IsUrl({}, { each: true })
  media: string[];
}
