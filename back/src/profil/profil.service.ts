import {
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { CreateProfilDto } from './dto/create-profil.dto';
import { UpdateProfilDto } from './dto/update-profil.dto';
import { PrismaService } from 'prisma/prisma.service';
import { profil } from 'prisma/generated/prisma/client';
import { AddressService } from 'src/address/address.service';

@Injectable()
export class ProfilService {
  constructor(
    private prismaService: PrismaService,
    private addressService: AddressService,
  ) {}

  async create(userId: number, createProfilDto: CreateProfilDto) {
    // Vérifie si le profil existe déjà
    const existing = await this.prismaService.profil.findUnique({
      where: { user_id: userId },
    });
    if (existing) {
      throw new ConflictException('Profil already exists');
    }
    // Sépare l'adresse des autres données
    const { address, ...profilData } = createProfilDto;
    let addressId: number | undefined;
    // Si une adresse est fournie, elle est créée en même temps que le profil
    if (address) {
      const createdAddress = await this.addressService.create(address);
      addressId = createdAddress.id;
    }

    return this.prismaService.profil.create({
      data: {
        ...profilData, // Données du profil
        user: { connect: { id: userId } }, // Lien avec l'utilisateur
        ...(addressId && {
          address: { connect: { id: addressId } }, // Lien avec l'adresse si elle existe
        }),
      },
      include: { address: true },
    });
  }

  async findAll(): Promise<profil[]> {
    return this.prismaService.profil.findMany({
      include: { address: true },
    });
  }

  async findOneByOwnerId(userId: number): Promise<profil> {
    const profil = await this.prismaService.profil.findUnique({
      where: { user_id: userId },
      include: { address: true },
    });
    if (!profil) {
      throw new NotFoundException('Profil not found');
    }
    if (profil.user_id !== userId) {
      throw new NotFoundException('Not authorized');
    }
    return profil;
  }

  async update(
    userId: number,
    updateProfilDto: UpdateProfilDto,
  ): Promise<profil> {
    const profil = await this.findOneByOwnerId(userId);

    const { address, ...profilData } = updateProfilDto;

    if (address) {
      if (profil.address_id) {
        // AddressService.update ignore tout id transmis : seule l'adresse du profil est modifiée
        await this.addressService.update(profil.address_id, address);
      }
    }

    return this.prismaService.profil.update({
      where: { user_id: userId },
      data: {
        ...profilData,
      },
      include: { address: true },
    });
  }
}
