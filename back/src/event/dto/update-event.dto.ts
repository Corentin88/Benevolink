import { PartialType } from '@nestjs/mapped-types';
import { CreateEventDto } from './create-event.dto';
import { IsEnum, IsInt, ValidateNested,IsOptional, IsArray } from 'class-validator';
import { event_status } from 'prisma/generated/prisma/enums';
import { UpdateAddressDto } from 'src/address/dto/update-address.dto';
import { Type } from 'class-transformer';
import { UpdateTaskDto } from 'src/task/dto/update-task.dto';

export class UpdateEventDto extends PartialType(CreateEventDto) {
    @IsInt()
    id: number

    @IsInt()
    address_id: number

    @IsEnum(event_status)
    status: event_status

    @ValidateNested({ each: true })
    @Type(() => UpdateAddressDto)
    address: UpdateAddressDto

    @ValidateNested({ each: true })
    @Type(() => UpdateTaskDto)
    Tasks: UpdateTaskDto[]& any

}
