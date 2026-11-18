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
}
