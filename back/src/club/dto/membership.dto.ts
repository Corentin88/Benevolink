import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  organization_status,
  organization_verification,
} from 'prisma/generated/prisma/enums';

/** POST /club/:id/invitations */
export class InviteManagerDto {
  @IsEmail()
  @MaxLength(100)
  mail: string;
}

/** POST /club/:id/transfer */
export class TransferOwnershipDto {
  @IsInt()
  @Min(1)
  toUserId: number;
}

/** PATCH /club/:id/verification (admin) */
export class SetClubVerificationDto {
  @IsBoolean()
  verified: boolean;
}

/** POST /club/:id/suspend (admin) */
export class SuspendClubDto {
  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  reason: string;
}

/** GET /club (admin) : filtres optionnels */
export class AdminClubQueryDto {
  @IsOptional()
  @IsEnum(organization_status)
  status?: organization_status;

  @IsOptional()
  @IsEnum(organization_verification)
  verification?: organization_verification;
}
