import { PartialType } from '@nestjs/mapped-types';
import { IsNotEmpty, isNumber, IsNumber, IsOptional, IsString } from 'class-validator';
import { CreateAddressDto } from './create-address.dto';

export class UpdateAddressDto extends CreateAddressDto{

    @IsNumber()
    id: number;
}
