import { Test, TestingModule } from "@nestjs/testing"
import { PrismaService } from "../../prisma/prisma.service";
import { SkillCategoryService } from "./skill_category.service";

const prismaMock = {
    skill_category: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn()
    }
}

jest.mock('../../prisma/prisma.service', () => ({
    PrismaService: jest.fn().mockImplementation(() => prismaMock),
}));




describe('skill_category', () => {

    let service: SkillCategoryService

    beforeEach(async () => {

        const module: TestingModule = await Test.createTestingModule({
            providers: [
                SkillCategoryService,
                {
                    provide: PrismaService,
                    useValue: prismaMock
                }
            ]
        }).compile();

        service = module.get<SkillCategoryService>(SkillCategoryService);


    })

    describe('when the findOne Method is called', () => {


        it('should return a existant skill category', async () => {
            const fakePrismaData = {
                id: 123,
                name: 'super Catégorie'
            };
            prismaMock.skill_category.findUnique.mockResolvedValue(fakePrismaData)
            let result = await service.findOne('super Catégorie');
            expect(result).toBe(fakePrismaData)
            expect(prismaMock.skill_category.findUnique).toHaveBeenCalledTimes(1)
            expect(prismaMock.skill_category.findUnique).toHaveBeenCalledWith({
                where: { name: 'super Catégorie' },
            })
        })



    })
    describe('when the findAll Method is called', () => {

        it('should return all skill categories', async () => {
            const fakePrismaData = [
                {
                    id: 123,
                    name: 'super Catégorie'
                },
                {
                    id: 456,
                    name: 'mega Catégorie'
                }
            ];
            prismaMock.skill_category.findMany.mockResolvedValue(fakePrismaData)
            let result = await service.findAll();
            expect(result).toBe(fakePrismaData)
            expect(prismaMock.skill_category.findMany).toHaveBeenCalledTimes(1)
        })
    })
    describe('when the update Method is called', () => {

        it('should update a skill category', async () => {
            const fakePrismaData = {
                id: 123,
                name: 'mega Catégorie'
            };
            prismaMock.skill_category.update.mockResolvedValue(fakePrismaData)
            let result = await service.update('super Catégorie', { name: 'mega Catégorie' });
            expect(result).toBe(fakePrismaData)
            expect(prismaMock.skill_category.update).toHaveBeenCalledTimes(1)
            expect(prismaMock.skill_category.update).toHaveBeenCalledWith({
                where: { name: 'super Catégorie' },
                data: { name: 'mega Catégorie' },
            })
        })
    })
    describe('when the remove Method is called', () => {
        it('should remove a skill category', async () => {
            const fakePrismaData = {
                id: 123,
                name: 'mega Catégorie'
            };
            prismaMock.skill_category.delete.mockResolvedValue(fakePrismaData)
            let result = await service.remove('mega Catégorie');
            expect(result).toBe(fakePrismaData)
            expect(prismaMock.skill_category.delete).toHaveBeenCalledTimes(1)
            expect(prismaMock.skill_category.delete).toHaveBeenCalledWith({
                where: { name: 'mega Catégorie' },
            })
        })

    })

})