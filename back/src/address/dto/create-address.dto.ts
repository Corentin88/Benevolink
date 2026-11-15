import { Type } from "class-transformer";
import { IsNumber, IsNotEmpty, IsOptional, IsString } from "class-validator";

export class CreateAddressDto {
    @IsString()
    @IsOptional()
    num?: string;

    @IsString()
    @IsOptional()
    street?: string;

    @IsString()
    @IsNotEmpty()
    city: string;

    @IsString()
    @IsNotEmpty()
    postal_code: string;

    @IsString()
    @IsNotEmpty()
    country: string;

    @Type(() => Number)
    @IsNumber()
    @IsOptional()
    latitude?: number;

    @Type(() => Number)
    @IsNumber()
    @IsOptional()
    longitude?: number;


}
