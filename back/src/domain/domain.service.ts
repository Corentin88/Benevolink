import { Injectable, NotFoundException } from '@nestjs/common';
import { CreateDomainDto } from './dto/create-domain.dto';
import { UpdateDomainDto } from './dto/update-domain.dto';
import { PrismaService } from 'prisma/prisma.service';
import { domain } from 'prisma/generated/prisma/client';

@Injectable()
export class DomainService {
  constructor(private prismaService: PrismaService) {}

  async create(createDomainDto: CreateDomainDto): Promise<domain> {
    const domain = await this.prismaService.domain.create({
      data: createDomainDto,
    });
    return domain;
  }

  async findAll(): Promise<domain[]> {
    return this.prismaService.domain.findMany();
  }

  async findOne(name: string): Promise<domain> {
    const domain = await this.prismaService.domain.findUnique({
      where: { name },
    });

    if (!domain) {
      throw new NotFoundException('Domain not found');
    }

    return domain;
  }

  async update(
    name: string,
    updateDomainDto: UpdateDomainDto,
  ): Promise<domain> {
    await this.findOne(name);
    const domain = await this.prismaService.domain.update({
      where: { name },
      data: updateDomainDto,
    });
    return domain;
  }

  async remove(name: string): Promise<domain> {
    await this.findOne(name);
    const domain = await this.prismaService.domain.delete({
      where: { name },
    });
    return domain;
  }
}
