import { Type } from "class-transformer";
import { ArrayNotEmpty, IsArray, IsBoolean, IsDate, IsNotEmpty, IsNumber, IsOptional, IsString, ValidateNested } from "class-validator";
import { CreateAddressDto } from "src/address/dto/create-address.dto";
import { CreateMediaAssociationDto } from "src/media_association/dto/create-media_association.dto";
import { CreateTaskDto } from "src/task/dto/create-task.dto";

export class CreateEventDto {
    @IsString()
    @IsOptional()
    name: string;

    @IsOptional()
    @ValidateNested({ each: true })
    @Type(() => CreateAddressDto)
    address: CreateAddressDto;

    @IsOptional()
    @IsString()
    description: string;

    @IsOptional()
    @IsString()
    organization: string;

    @IsNumber()
    @IsOptional()
    organization_id: number;

    @IsDate()
    @IsOptional()
    @Type(() => Date)
    StartDate: Date;

    @IsDate()
    @IsOptional()
    @Type(() => Date)
    EndDate: Date;

    @IsArray()
    @IsOptional()
    @IsString({ each: true })
    Domain: string[];

    @IsOptional()
    @IsArray()
    @ValidateNested({ each: true })
    @Type(() => CreateMediaAssociationDto)
    Images: CreateMediaAssociationDto[];

    // Validation imbriquée obligatoire : sans elle, les objets bruts étaient transmis tels quels
    // à Prisma (écritures imbriquées arbitraires, ex. task_assign).
    @IsOptional()
    @IsArray()
    @ValidateNested({ each: true })
    @Type(() => CreateTaskDto)
    Tasks: CreateTaskDto[];

    @IsBoolean()
    @IsNotEmpty()
    isPublish: boolean;
}
