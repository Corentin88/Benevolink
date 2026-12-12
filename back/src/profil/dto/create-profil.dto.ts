import {
  IsString,
  IsUrl,
  IsNotEmpty,
  IsOptional,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { CreateAddressDto } from '../../address/dto/create-address.dto';
import { Type } from 'class-transformer';

export class CreateProfilDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  first_name: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  last_name: string;

  @IsString()
  @IsOptional()
  @MaxLength(2000)
  description?: string;

  /**
   * Ancien lien vers une photo hébergée : accepté pour compatibilité mais IGNORÉ par le service
   * (photo = téléversement, POST /account/avatar). Jamais de nouvelle URL externe enregistrée.
   */
  @IsUrl({ protocols: ['https', 'http'], require_protocol: true })
  @IsOptional()
  @MaxLength(255)
  profil_picture?: string;

  @IsString()
  @IsOptional()
  @MaxLength(20)
  @Matches(/^[0-9+().\s-]*$/, {
    message: 'Numéro de téléphone invalide',
  })
  phone_number?: string;

  @IsOptional()
  @ValidateNested() // Valide récursivement les propriétés de l'objet imbriqué, cela veut dire que si l'objet CreateAddressDto a des propriétés qui sont des objets, elles seront aussi validées
  @Type(() => CreateAddressDto) // Transforme l'objet JSON en instance de CreateAddressDto
  address?: CreateAddressDto;
}
