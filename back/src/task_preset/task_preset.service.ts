import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import { CreateTaskPresetDto } from './dto/create-task_preset.dto';
import { SkillCategoryService } from 'src/skill_category/skill_category.service';

@Injectable()
export class TaskPresetService {
    constructor(private prismaService: PrismaService, private categoryService: SkillCategoryService) { }

    async create(createTaskPreset: CreateTaskPresetDto) {
        const categories =
            createTaskPreset.skill_category?.length
                ? createTaskPreset.skill_category
                : ['Autre'];

        for (const category of categories) {
            await this.categoryService.findOne(category);
        }

        const { skill_category, ...taskPresetClean } = createTaskPreset;

        const taskPresetData = {
            ...taskPresetClean,
            taskpreset_skill_category: {
                create: categories.map((cat) => ({
                    skill_category: {
                        connect: { name: cat },
                    },
                })),
            },
        };

        const taskPreset = await this.prismaService.task_preset.create({
            data: taskPresetData,
            include: {
                taskpreset_skill_category: {
                    omit:{taskpreset_id:true}
                },
            },
        });

        return taskPreset;
    }

    async findAll() {
        return this.prismaService.task_preset.findMany({
            include: {
                taskpreset_skill_category: {
                    omit:{taskpreset_id:true}
                },
            },
        });
    }

    async findOne(id :number){
        const task_preset = await this.prismaService.task_preset.findUnique({
            where:{id},
            include: {
                taskpreset_skill_category: {
                    omit:{taskpreset_id:true}
                },
            },
        })

        if(!task_preset){
            throw new NotFoundException('TaskPreset not found');
        }
        return task_preset;
    }

    async remove(id:number){
        const task_preset = await this.prismaService.task_preset.delete({
            where:{id}
        });
        return task_preset;
    }

}
