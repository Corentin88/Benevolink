import { Injectable, NotFoundException } from '@nestjs/common';
import { CreateMediaAssociationDto } from './dto/create-media_association.dto';
import { UpdateMediaAssociationDto } from './dto/update-media_association.dto';
import { PrismaService } from 'prisma/prisma.service';
import { media_association } from 'prisma/generated/prisma/client';

@Injectable()
export class MediaAssociationService {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    createMediaAssociationDto: CreateMediaAssociationDto,
  ): Promise<media_association> {
    const mediaAssociation = await this.prisma.media_association.create({
      data: createMediaAssociationDto,
    });
    return mediaAssociation;
  }

  async findAll(): Promise<media_association[]> {
    return this.prisma.media_association.findMany();
  }

  async findOne(id: number): Promise<media_association> {
    const mediaAssociation = await this.prisma.media_association.findUnique({
      where: { id },
    });
    if (!mediaAssociation) {
      throw new NotFoundException('Media association not found');
    }
    return mediaAssociation;
  }

  async update(
    id: number,
    updateMediaAssociationDto: UpdateMediaAssociationDto,
  ): Promise<media_association> {
    await this.findOne(id);
    const mediaAssociationUpdated = await this.prisma.media_association.update({
      where: { id },
      data: updateMediaAssociationDto,
    });
    return mediaAssociationUpdated;
  }

  async remove(id: number): Promise<void> {
    await this.findOne(id);
    await this.prisma.media_association.delete({
      where: { id },
    });
    // return mediaAssociationDeleted;
  }
}
