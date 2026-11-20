import { IsBoolean, IsOptional } from 'class-validator';

/** Mise à jour partielle des préférences facultatives (lot 5c). */
export class UpdateNotificationPreferencesDto {
  @IsOptional()
  @IsBoolean()
  missionReminderEmail?: boolean;

  @IsOptional()
  @IsBoolean()
  offerReminderEmail?: boolean;

  @IsOptional()
  @IsBoolean()
  infoEmail?: boolean;

  @IsOptional()
  @IsBoolean()
  infoInApp?: boolean;

  /** Lot 8 : favoris et associations suivies */
  @IsOptional()
  @IsBoolean()
  followedPublication?: boolean;

  @IsOptional()
  @IsBoolean()
  favoriteSeat?: boolean;

  @IsOptional()
  @IsBoolean()
  favoriteChange?: boolean;

  @IsOptional()
  @IsBoolean()
  favoriteReminder?: boolean;

  @IsOptional()
  @IsBoolean()
  discoveryEmail?: boolean;
}
