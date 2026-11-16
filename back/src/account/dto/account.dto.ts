import {
  Equals,
  IsBoolean,
  IsEmail,
  IsOptional,
  IsString,
  IsStrongPassword,
  MaxLength,
} from 'class-validator';
import { PASSWORD_RULES } from 'src/user/dto/create-user.dto';

export class ChangePasswordDto {
  @IsString()
  @MaxLength(200)
  currentPassword: string;

  @IsStrongPassword(PASSWORD_RULES)
  @MaxLength(200)
  newPassword: string;
}

export class RequestEmailChangeDto {
  @IsEmail()
  @MaxLength(100)
  mail: string;

  @IsString()
  @MaxLength(200)
  currentPassword: string;
}

export class ConfirmEmailChangeDto {
  @IsString()
  @MaxLength(200)
  token: string;
}

/** Mot saisi par l'utilisateur pour confirmer une action irréversible. */
export const DELETE_CONFIRMATION_WORD = 'SUPPRIMER';

export class DeleteAccountDto {
  @IsString()
  @MaxLength(200)
  currentPassword: string;

  @Equals(DELETE_CONFIRMATION_WORD, {
    message: `Saisissez ${DELETE_CONFIRMATION_WORD} pour confirmer`,
  })
  confirmation: string;

  @IsOptional()
  @IsBoolean()
  archiveOwnedOrganizations?: boolean;
}

/** Suppression d'un compte par un administrateur (identité de l'admin déjà établie). */
export class AdminDeleteAccountDto {
  @IsOptional()
  @IsBoolean()
  archiveOwnedOrganizations?: boolean;
}
