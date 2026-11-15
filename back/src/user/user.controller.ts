import { Controller, Get, Post, Body, Patch, Param, Delete, ConflictException } from '@nestjs/common';
import { UserService } from './user.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto, UpdateUserRoleDto } from './dto/update-user.dto';
import { Public } from 'src/utils/decorators/public-decorators';
import { Roles } from 'src/utils/decorators/roles.decorators';
import { user_role } from 'prisma/generated/prisma/client';

@Roles(user_role.admin)
@Controller('user')
export class UserController {
  constructor(private readonly userService: UserService) { }

  // Création de compte depuis le back-office (tous rôles, y compris admin).
  // Protégée par @Roles(admin) au niveau du contrôleur : jeton admin vérifié par AuthGuard + RolesGuard.
  @Post()
  async create(@Body() createUserDto: CreateUserDto) {
    if (await this.userService.countByEmail(createUserDto.mail)) throw new ConflictException('Email already exists');
    return this.userService.create(createUserDto);
  }


  @Get()
  findAll() {
    return this.userService.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.userService.findOne(+id);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() updateUserDto: UpdateUserDto) {
    return this.userService.update(+id, updateUserDto);
  }
  @Roles(user_role.admin)
  @Patch(':id/role')
  updateRole(@Param('id') id: string, @Body() dto: UpdateUserRoleDto) {
    return this.userService.updateRole(+id, dto.role);
  }
  @Roles(user_role.admin)
  @Patch("admin/:id/credentials")
  updateCredentials(
    @Param("id") id: string,
    @Body() body: { mail?: string; password?: string }
  ) {
    return this.userService.update(+id, body);
  }
  @Roles(user_role.admin)
  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.userService.remove(+id);
  }

  @Roles(user_role.admin)
  @Get(':id/details')
  findOneWithDetails(@Param('id') id: string) {
    return this.userService.findOneWithDetails(+id);
  }
}
