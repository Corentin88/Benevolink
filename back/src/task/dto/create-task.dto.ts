import { Type } from "class-transformer";
import { IsArray, IsDate, IsEnum, IsInt, IsNotEmpty, IsOptional, IsString } from "class-validator";
import { task_status, task_type } from "prisma/generated/prisma/enums";

export class CreateTaskDto {
    @IsString()
    @IsNotEmpty()
    name:string

    @IsNotEmpty()
    @IsString()
    description:string;

    @IsDate()
    @IsNotEmpty()
    @Type(() => Date)
    start : Date;

    @IsDate()
    @IsNotEmpty()
    @Type(() => Date)
    end : Date;

    @IsEnum(task_type)
    type:task_type

    @IsEnum(task_status)
    status:task_status

    @IsInt()
    number_of_volunteer:number;

    @IsArray()
    @IsOptional()
    @IsString({ each: true })
    skill_category:string[]

    @IsOptional()
    slot_task

}
