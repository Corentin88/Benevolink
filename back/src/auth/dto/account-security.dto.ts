import {
  IsEmail,
  IsNotEmpty,
  IsString,
  IsStrongPassword,
  MaxLength,
} from 'class-validator';
import { PASSWORD_RULES } from 'src/user/dto/create-user.dto';

/** Jeton reçu par e-mail (base64url, 43 caractères ; toute autre valeur est rejetée comme invalide). */
class TokenDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(256)
  token: string;
}

export class VerifyEmailDto extends TokenDto {}

export class ForgotPasswordDto {
  @IsEmail()
  @MaxLength(100)
  mail: string;
}

export class ResetPasswordDto extends TokenDto {
  @IsStrongPassword(PASSWORD_RULES)
  password: string;
}
