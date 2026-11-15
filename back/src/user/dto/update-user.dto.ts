import { IsEmail, IsEnum, IsOptional, IsStrongPassword } from 'class-validator';
import { user_role } from 'prisma/generated/prisma/enums';

/** Changement de rôle : uniquement via PATCH /user/:id/role (admin). */
export class UpdateUserRoleDto {
  @IsEnum(user_role)
  role: user_role;
}

/**
 * Identifiants modifiables par un admin. Le rôle, le refresh token et le profil
 * ne passent jamais par ce DTO (routes dédiées).
 */
export class AdminUpdateCredentialsDto {
  @IsOptional()
  @IsEmail()
  mail?: string;

  @IsOptional()
  @IsStrongPassword({
    minLength: 8,
    minLowercase: 0,
    minUppercase: 0,
    minNumbers: 0,
    minSymbols: 0,
  })
  password?: string;
}
