import { Controller, Get, Post, Body, Patch, Param, Delete, NotFoundException } from '@nestjs/common';
import { DomainService } from './domain.service';
import { CreateDomainDto } from './dto/create-domain.dto';
import { UpdateDomainDto } from './dto/update-domain.dto';
import { domain } from 'prisma/generated/prisma/client';
import { Roles } from 'src/utils/decorators/roles.decorators';
import { Public } from 'src/utils/decorators/public-decorators';
import { user_role } from 'prisma/generated/prisma/client';

@Roles(user_role.admin)
@Controller()
export class DomainController {
  constructor(private readonly domainService: DomainService) { }
  @Public()
  @Get('domain')
  findAll(): Promise<domain[]> {
    return this.domainService.findAll();
  }

  @Get('domain/:name')
  async findOne(@Param('name') name: string): Promise<domain> {
    return this.domainService.findOne(name);
  }

  @Post('admin/create-domain')
  async create(@Body() createDomainDto: CreateDomainDto): Promise<domain> {
    const adminRole = user_role.admin;
    if (adminRole !== user_role.admin) {
      throw new Error('Unauthorized');
    }
    return this.domainService.create(createDomainDto);
  }

  @Patch('admin/update-domain/:name')
  async update(
    @Param('name') name: string,
    @Body() updateDomainDto: UpdateDomainDto,
  ): Promise<domain> {
    return this.domainService.update(name, updateDomainDto);
  }

  @Delete('admin/delete-domain/:name')
  async remove(@Param('name') name: string): Promise<domain> {
    return this.domainService.remove(name);
  }

}
