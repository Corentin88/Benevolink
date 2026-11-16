import {
  Controller,
  Get,
  Post,
  Body,
  Req,
  Patch,
  Param,
  Delete,
  ConflictException,
  ParseIntPipe,
} from '@nestjs/common';
import { UserService } from './user.service';
import type { AuthenticatedRequest } from 'src/auth/authenticated-request';
import { AdminDeleteAccountDto } from 'src/account/dto/account.dto';
import { CreateUserDto } from './dto/create-user.dto';
import {
  AdminUpdateCredentialsDto,
  UpdateUserRoleDto,
} from './dto/update-user.dto';
import { Roles } from 'src/utils/decorators/roles.decorators';
import { user_role } from 'prisma/generated/prisma/client';

// Toutes les routes sont réservées aux admins (AuthGuard + RolesGuard).
// Aucune réponse ne contient le hash du mot de passe ni le refresh token (SAFE_USER_OMIT).
@Roles(user_role.admin)
@Controller('user')
export class UserController {
  constructor(private readonly userService: UserService) {}

  // Création de compte depuis le back-office (tous rôles, y compris admin).
  @Post()
  async create(@Body() createUserDto: CreateUserDto) {
    if (await this.userService.countByEmail(createUserDto.mail))
      throw new ConflictException('Email already exists');
    return this.userService.create(createUserDto);
  }

  @Get()
  findAll() {
    return this.userService.findAll();
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.userService.findOnePublic(id);
  }

  // Mise à jour générique limitée à l'e-mail et au mot de passe :
  // le rôle ne change que via PATCH /user/:id/role.
  @Patch(':id')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AdminUpdateCredentialsDto,
  ) {
    return this.userService.updateCredentials(id, dto);
  }

  @Patch(':id/role')
  updateRole(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateUserRoleDto,
  ) {
    return this.userService.updateRole(id, dto.role);
  }

  @Patch('admin/:id/credentials')
  updateCredentials(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AdminUpdateCredentialsDto,
  ) {
    return this.userService.updateCredentials(id, dto);
  }

  /** Anonymisation (BL-IDENT-04) ; 409 si des associations actives possédées restent à résoudre. */
  @Delete(':id')
  remove(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthenticatedRequest,
    @Body() body: AdminDeleteAccountDto,
  ) {
    return this.userService.remove(id, req.user.userId, {
      archiveOwnedOrganizations: body?.archiveOwnedOrganizations,
    });
  }

  @Get(':id/details')
  findOneWithDetails(@Param('id', ParseIntPipe) id: number) {
    return this.userService.findOneWithDetails(id);
  }
}
