import { Transform } from 'class-transformer';
import { IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class DesignateCoOrganizerDto {
  @IsInt()
  @Min(1)
  userId!: number;
}

export class RemoveCoOrganizerDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() || undefined : value,
  )
  @IsString()
  @MaxLength(255)
  reason?: string;
}
