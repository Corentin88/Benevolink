import { IsString, IsOptional, IsUrl, IsInt } from 'class-validator';

export class CreateMediaAssociationDto {
  @IsString()
  title: string;

  @IsUrl()
  url: string;

  @IsOptional()
  @IsInt()
  organization_id?: number;

  @IsOptional()
  @IsInt()
  event_id?: number;
}
