import { Type } from 'class-transformer';
import {
  IsEmail,
  IsEnum,
  IsOptional,
  IsStrongPassword,
  ValidateNested,
} from 'class-validator';
import { user_role } from 'prisma/generated/prisma/client';
import { CreateProfilDto } from 'src/profil/dto/create-profil.dto';

/** Règles de mot de passe communes (inscription, réinitialisation, back-office). */
export const PASSWORD_RULES = {
  minLength: 8,
  minLowercase: 0,
  minUppercase: 0,
  minNumbers: 0,
  minSymbols: 0,
};

export class CreateUserDto {
  @IsEmail()
  mail: string;

  @IsStrongPassword(PASSWORD_RULES)
  password: string;

  /** Facultatif (défaut : volunteer). Inscription publique : volunteer uniquement. */
  @IsOptional()
  @IsEnum(user_role)
  role?: user_role;

  // @IsOptional()
  @ValidateNested() // Valide récursivement les propriétés de l'objet imbriqué, cela veut dire que si l'objet CreateAddressDto a des propriétés qui sont des objets, elles seront aussi validées
  @Type(() => CreateProfilDto) // Transforme l'objet JSON en instance de CreateAddressDto
  profil: CreateProfilDto;
}
