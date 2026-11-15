import { IsString, IsBoolean, IsNotEmpty, IsArray, IsUrl, IsOptional, ValidateNested } from "class-validator";
import { CreateClubAddressDto } from "../../address/dto/create-club-address.dto";
import { Type } from "class-transformer";

export class CreateClubDto {
    @IsString()
    @IsNotEmpty()
    name: string;

    @ValidateNested() // ✅ valide l'objet imbriqué
    @Type(() => CreateClubAddressDto) // ✅ class-transformer sait quel type instancier
    address: CreateClubAddressDto; // ✅ street obligatoire ici
    @IsString()
    @IsNotEmpty()
    description: string;
    @IsBoolean()
    @IsNotEmpty()
    is_public: boolean;
    @IsArray()
    @IsOptional()
    @IsString({ each: true })
    domains?: string[];
    @IsArray()
    @IsOptional()
    @IsUrl({}, { each: true })
    media: string[];

}
