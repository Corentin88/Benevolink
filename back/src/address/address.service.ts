import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { CreateAddressDto } from './dto/create-address.dto';
import { UpdateAddressDto } from './dto/update-address.dto';
import { address } from 'prisma/generated/prisma/client';
import { PrismaService } from 'prisma/prisma.service';
import { GeocodingService } from 'src/utils/serviceGeoLoc/geocoding.service';

@Injectable()
export class AddressService {
  constructor(
    private prismaService: PrismaService,
    private geocodingService: GeocodingService,
  ) {}

  async create(createAddressDto: CreateAddressDto): Promise<address> {
    try {
      // Geocode l'adresse pour obtenir les coordonnées
      const coords = await this.geocodingService.geocodeAddress({
        num: createAddressDto.num,
        street: createAddressDto.street,
        city: createAddressDto.city,
        postal_code: createAddressDto.postal_code,
        country: createAddressDto.country,
      });

      // Crée l'adresse avec les coordonnées
      return this.prismaService.address.create({
        data: {
          ...createAddressDto,
          latitude: coords.latitude,
          longitude: coords.longitude,
        },
      });
    } catch {
      throw new BadRequestException('Address not found');
    }
  }

  async findAll(): Promise<address[]> {
    return this.prismaService.address.findMany();
  }

  async findOne(id: number): Promise<address> {
    const address = await this.prismaService.address.findUnique({
      where: { id },
    });
    if (!address) {
      throw new NotFoundException('Address not found');
    }
    return address;
  }

  async update(
    id: number,
    updateAddressDto: UpdateAddressDto | (CreateAddressDto & { id?: number }),
  ): Promise<address> {
    await this.findOne(id);

    const coords = await this.geocodingService.geocodeAddress({
      num: updateAddressDto.num,
      street: updateAddressDto.street,
      city: updateAddressDto.city,
      postal_code: updateAddressDto.postal_code,
      country: updateAddressDto.country,
    });

    // On n'écrit jamais l'id transmis dans le corps : seule l'adresse ciblée par l'URL est modifiée
    const { id: _ignoredId, ...addressData } = updateAddressDto;
    return this.prismaService.address.update({
      where: { id },
      data: {
        ...addressData,
        latitude: coords.latitude,
        longitude: coords.longitude,
      },
    });
  }

  async remove(id: number): Promise<address> {
    await this.findOne(id);
    const addressDeleted = this.prismaService.address.delete({ where: { id } });
    return addressDeleted;
  }
}
