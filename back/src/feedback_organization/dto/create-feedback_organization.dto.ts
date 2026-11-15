import { IsBoolean, IsInt, IsNotEmpty, IsOptional, IsPositive, IsString, MaxLength } from "class-validator";

export class CreateFeedbackOrganizationDto {

    @IsString()
    @IsOptional()
    @MaxLength(2000)
    description?: string;

    @IsBoolean()
    @IsNotEmpty()
    recommendation: boolean;

    @IsInt()
    @IsPositive()
    user_id: number;

    @IsInt()
    @IsPositive()
    task_id: number;
}
