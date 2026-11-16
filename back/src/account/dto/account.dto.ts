import {
  IsEmail,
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
