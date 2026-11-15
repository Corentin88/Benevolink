import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  ParseIntPipe,
} from '@nestjs/common';
import { AddressService } from './address.service';
import { CreateAddressDto } from './dto/create-address.dto';
import { UpdateAddressDto } from './dto/update-address.dto';
import { address } from 'prisma/generated/prisma/client';
import { Roles } from 'src/utils/decorators/roles.decorators';
import { user_role } from 'prisma/generated/prisma/client';

// S5 : les adresses sont des données personnelles (domicile des bénévoles/organisateurs).
// Elles se gèrent via leur ressource parente (profil, association, événement), qui porte
// le contrôle de propriété. L'accès direct par id est réservé à l'administration.
@Roles(user_role.admin)
@Controller('address')
export class AddressController {
  constructor(private readonly addressService: AddressService) {}

  @Post('create')
  async create(@Body() createAddressDto: CreateAddressDto): Promise<address> {
    return this.addressService.create(createAddressDto);
  }
  @Get()
  findAll(): Promise<address[]> {
    return this.addressService.findAll();
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number): Promise<address> {
    return this.addressService.findOne(id);
  }

  @Patch(':id')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() updateAddressDto: UpdateAddressDto,
  ): Promise<address> {
    return this.addressService.update(id, updateAddressDto);
  }

  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number): Promise<address> {
    return this.addressService.remove(id);
  }
}
