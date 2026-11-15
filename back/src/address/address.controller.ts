import { Controller, Get, Post, Body, Patch, Param, Delete } from '@nestjs/common';
import { AddressService } from './address.service';
import { CreateAddressDto } from './dto/create-address.dto';
import { UpdateAddressDto } from './dto/update-address.dto';
import { Public } from 'src/utils/decorators/public-decorators';
import { address } from 'prisma/generated/prisma/client';
import { Roles } from 'src/utils/decorators/roles.decorators';
import { user_role } from 'prisma/generated/prisma/client';

@Roles(user_role.organisator,user_role.admin)
@Controller('address')
export class AddressController {
  constructor(private readonly addressService: AddressService) {}

  @Post('create')
  async create(@Body() createAddressDto: CreateAddressDto): Promise<address> {
    return this.addressService.create(createAddressDto);
  }
  @Roles(user_role.admin)
  @Get()
  findAll(): Promise<address[]> {
    return this.addressService.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string): Promise<address> {
    return this.addressService.findOne(+id);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() updateAddressDto: UpdateAddressDto): Promise<address> {
    return this.addressService.update(+id, updateAddressDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string): Promise<address> {
    return this.addressService.remove(+id);
  }
}
