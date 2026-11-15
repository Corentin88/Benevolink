import { IsString, IsUrl, IsNotEmpty, IsOptional, ValidateNested } from "class-validator"
import { CreateAddressDto } from "../../address/dto/create-address.dto"
import { Type } from "class-transformer"

export class CreateProfilDto {
    @IsString()
    @IsNotEmpty()
    first_name: string

    @IsString()
    @IsNotEmpty()
    last_name: string

    @IsString()
    @IsOptional()
    description?: string

    @IsUrl()
    @IsOptional()
    profil_picture?: string

    @IsString()
    @IsOptional()
    phone_number?: string

    @IsOptional()
    @ValidateNested() // Valide récursivement les propriétés de l'objet imbriqué, cela veut dire que si l'objet CreateAddressDto a des propriétés qui sont des objets, elles seront aussi validées
    @Type(() => CreateAddressDto) // Transforme l'objet JSON en instance de CreateAddressDto
    address?: CreateAddressDto
}
