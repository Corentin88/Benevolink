import { IsString, IsBoolean, IsNotEmpty, IsArray, ArrayNotEmpty, IsOptional, IsUrl } from "class-validator";
import { UpdateAddressDto } from 'src/address/dto/update-address.dto';

export class UpdateClubDto {
    @IsString()
    @IsNotEmpty()
    @IsOptional()
    name: string;

    @IsString()
    @IsNotEmpty()
    @IsOptional()
    description: string;

    @IsBoolean()
    @IsNotEmpty()
    @IsOptional()
    is_public: boolean;

    @IsArray()
    @ArrayNotEmpty()
    @IsOptional()
    @IsString({ each: true })
    domains: string[];

    @IsNotEmpty()
    @IsOptional()
    address: UpdateAddressDto;

    @IsNotEmpty()
    @IsOptional()
    @IsArray()
    @ArrayNotEmpty()
    @IsOptional()
    @IsUrl({}, { each: true })
    media: string[];
}
