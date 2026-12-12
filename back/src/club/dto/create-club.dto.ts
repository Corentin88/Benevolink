import {
  IsString,
  IsBoolean,
  IsNotEmpty,
  IsArray,
  IsOptional,
  ValidateNested,
} from 'class-validator';
import { CreateClubAddressDto } from '../../address/dto/create-club-address.dto';
import { Type } from 'class-transformer';

export class CreateClubDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @ValidateNested() // ✅ valide l'objet imbriqué
  @Type(() => CreateClubAddressDto) // ✅ class-transformer sait quel type instancier
  address: CreateClubAddressDto; // ✅ street obligatoire ici
  @IsString()
  @IsNotEmpty()
  description: string;
  /**
   * @deprecated Remplacé par `organization.status` (jalon 2a). Encore accepté pour
   * compatibilité avec le front actuel, mais ignoré par le service.
   */
  @IsBoolean()
  @IsOptional()
  is_public?: boolean;
  @IsArray()
  @IsOptional()
  @IsString({ each: true })
  domains?: string[];
  // Images : téléversement (POST /club/:id/images/:kind), plus aucune URL externe acceptée
}
