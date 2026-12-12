import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/** Bornes fines (longueur minimale, caractères) contrôlées par les services. */
export class ReasonDto {
  @IsString()
  @MaxLength(2000)
  reason!: string;
}

export class WarningDto extends ReasonDto {
  @IsInt()
  @Min(1)
  userId!: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  messageId?: number;
}

export class ExclusionDto extends ReasonDto {
  @IsInt()
  @Min(1)
  userId!: number;
}

export class CreateReportDto {
  @IsInt()
  @Min(0)
  roomId!: number;

  @IsIn(['message', 'attachment', 'announcement', 'behavior', 'moderation'])
  targetType!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  messageId?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  attachmentId?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  userId?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  moderationId?: number;

  @IsIn([
    'harassment',
    'discrimination',
    'threat',
    'spam',
    'personal_data',
    'inappropriate',
    'abuse_of_power',
    'other',
  ])
  reason!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  details?: string;

  @IsOptional()
  @IsBoolean()
  toAdmin?: boolean;
}

export class TeamDecisionDto {
  @IsIn(['upheld', 'rejected'])
  decision!: string;

  @IsString()
  @MaxLength(2000)
  note!: string;

  @IsOptional()
  @IsBoolean()
  remove?: boolean;

  @IsOptional()
  @IsBoolean()
  warn?: boolean;
}

export class AdminDecisionDto extends TeamDecisionDto {
  @IsOptional()
  @IsBoolean()
  restore?: boolean;

  @IsOptional()
  @IsBoolean()
  liftExclusion?: boolean;

  @IsOptional()
  @IsBoolean()
  suspend?: boolean;
}

export class ModerationCursorDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  cursor?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class TeamReportsQueryDto extends ModerationCursorDto {
  @IsOptional()
  @IsIn(['open', 'closed'])
  status?: string;
}

export class AdminReportsQueryDto {
  @IsOptional()
  @IsIn(['open', 'upheld', 'rejected', 'all'])
  status?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

export class PreviewQueryDto {
  @IsString()
  @MaxLength(400)
  token!: string;
}
