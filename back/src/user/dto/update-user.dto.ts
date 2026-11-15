import { PartialType } from '@nestjs/mapped-types';
import { CreateUserDto } from './create-user.dto';
import { IsEnum } from 'class-validator';
import { user_role } from 'prisma/generated/prisma/enums';

export class UpdateUserDto extends PartialType(CreateUserDto) {
    refreshToken?: string
}
export class UpdateUserRoleDto {
  @IsEnum(user_role)
  role: user_role;
}