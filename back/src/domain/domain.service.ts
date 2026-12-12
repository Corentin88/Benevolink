import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DEFAULT_DOMAIN_NAME, isDefaultDomain } from './domain.constants';
import { CreateDomainDto } from './dto/create-domain.dto';
import { UpdateDomainDto } from './dto/update-domain.dto';
import { PrismaService } from 'prisma/prisma.service';
import { domain } from 'prisma/generated/prisma/client';

@Injectable()
export class DomainService {
  constructor(private prismaService: PrismaService) {}

  /** Le domaine par défaut des associations ne peut être ni supprimé ni renommé (409). */
  private assertNotDefault(name: string) {
    if (isDefaultDomain(name)) {
      throw new ConflictException(
        `Le domaine « ${DEFAULT_DOMAIN_NAME} » est le domaine par défaut des associations : il ne peut être ni supprimé ni renommé.`,
      );
    }
  }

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
    this.assertNotDefault(name);
    await this.findOne(name);
    const domain = await this.prismaService.domain.update({
      where: { name },
      data: updateDomainDto,
    });
    return domain;
  }

  async remove(name: string): Promise<domain> {
    this.assertNotDefault(name);
    await this.findOne(name);
    const domain = await this.prismaService.domain.delete({
      where: { name },
    });
    return domain;
  }
}
