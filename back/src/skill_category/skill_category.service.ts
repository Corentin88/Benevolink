import { Injectable, NotFoundException } from '@nestjs/common';
import { skill_category } from 'prisma/generated/prisma/client';
import { PrismaService } from 'prisma/prisma.service';
import { CreateSkillCategoryDto } from './dto/create-skill_category.dto';
import { UpdateSkillCategoryDto } from './dto/update-skill_category.dto';

@Injectable()
export class SkillCategoryService {
    constructor(private prismaService: PrismaService) { }

    async create(createSkillCategoryDto: CreateSkillCategoryDto): Promise<skill_category> {
        return this.prismaService.skill_category.create({
            data: createSkillCategoryDto,
        });
    }

    async findAll(): Promise<skill_category[]> {
        return this.prismaService.skill_category.findMany();
    }

    async findOne(name: string): Promise<skill_category> {
        const skill_category = await this.prismaService.skill_category.findUnique({
            where: { name },
        });

        if (!skill_category) {
            throw new NotFoundException('Skill Category not found');
        }

        return skill_category;
    }

    async update(name: string, updateSkillCategoryDto: UpdateSkillCategoryDto): Promise<skill_category> {
        await this.findOne(name);
        const skill_category = await this.prismaService.skill_category.update({
            where: { name },
            data: updateSkillCategoryDto,
        });
        return skill_category;
    }

    async remove(name: string): Promise<skill_category> {
        await this.findOne(name);
        const skill_category = await this.prismaService.skill_category.delete({
            where: { name },
        });
        return skill_category;
    }

}
