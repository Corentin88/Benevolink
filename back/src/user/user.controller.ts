import { Controller, Get, Post, Body, Patch, Param, Delete } from '@nestjs/common';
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
