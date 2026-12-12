import { Type } from 'class-transformer';
import { IsInt, Min } from 'class-validator';

/** Version attendue pour une suppression (`?version=`), verrou optimiste. */
export class VersionQueryDto {
  @Type(() => Number)
  @IsInt()
  @Min(0)
  version: number;
}
