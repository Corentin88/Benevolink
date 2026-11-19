import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  Max,
  ValidateIf,
} from 'class-validator';

/** Cibles de mention structurées (contrôlées par `sanitizeMentions` et les droits du salon). */
export class SendMessageDto {
  @IsString()
  @MaxLength(36)
  clientId!: string;

  /** Borne fine (4 000 caractères) contrôlée par le service, après normalisation */
  @IsString()
  @MaxLength(20_000)
  body!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  replyToId?: number;

  @IsOptional()
  @IsObject()
  mentions?: Record<string, unknown>;

  /** Lot 7g : pièces jointes déjà téléversées (nombre borné par le rôle côté service) */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsInt({ each: true })
  @Min(1, { each: true })
  attachmentIds?: number[];
}

export class AttachmentListQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @IsIn(['image', 'pdf', 'document', 'spreadsheet', 'presentation', 'text'])
  kind?: 'image' | 'pdf' | 'document' | 'spreadsheet' | 'presentation' | 'text';

  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  mine?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  cursor?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(60)
  limit?: number;
}

export class DownloadQueryDto {
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' || value === '1')
  @IsBoolean()
  inline?: boolean;
}

export class AnnouncementDto extends SendMessageDto {
  @IsString()
  @MaxLength(1_000)
  title!: string;

  @IsOptional()
  @IsBoolean()
  requiresAck?: boolean;
}

export class EditMessageDto {
  @IsString()
  @MaxLength(20_000)
  body!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1_000)
  title?: string;

  @IsOptional()
  @IsObject()
  mentions?: Record<string, unknown>;

  @IsOptional()
  @IsInt()
  @Min(0)
  version?: number;
}

export class ReactionDto {
  @IsString()
  @MaxLength(16)
  emoji!: string;

  @IsBoolean()
  active!: boolean;
}

export class MarkReadDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  messageId?: number;
}

export class MuteDto {
  @IsBoolean()
  muted!: boolean;
}

export class ChatPreferencesDto {
  @IsOptional()
  @IsBoolean()
  hidePresence?: boolean;

  @IsOptional()
  @IsBoolean()
  mentionEmail?: boolean;

  @IsOptional()
  @IsBoolean()
  replyEmail?: boolean;

  @IsOptional()
  @IsIn(['never', 'hourly', 'daily', 'weekly'])
  digest?: 'never' | 'hourly' | 'daily' | 'weekly';
}

export class FeaturedBadgesDto {
  /** `null` = sélection automatique */
  @ValidateIf((_o, v) => v !== null)
  @IsArray()
  @ArrayMaxSize(3)
  @IsString({ each: true })
  @MaxLength(160, { each: true })
  codes!: string[] | null;
}

export class RoomListQueryDto {
  @IsOptional()
  @IsIn(['all', 'unread', 'active', 'ended'])
  filter?: 'all' | 'unread' | 'active' | 'ended';

  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  cursor?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}

export class MessagesQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  before?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  after?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  around?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  /** Messages précis (actualisation), séparés par des virgules */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string'
      ? value
          .split(',')
          .map((v) => Number(v))
          .filter((v) => Number.isInteger(v) && v > 0)
          .slice(0, 50)
      : value,
  )
  @IsArray()
  @IsInt({ each: true })
  ids?: number[];
}

export class SearchQueryDto {
  @IsString()
  @MaxLength(100)
  q!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  before?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}

export class CursorQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  before?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}

export class ParticipantsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  taskId?: number;
}
