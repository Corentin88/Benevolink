import { PartialType } from '@nestjs/mapped-types';
import { CreateMediaAssociationDto } from './create-media_association.dto';

export class UpdateMediaAssociationDto extends PartialType(
  CreateMediaAssociationDto,
) {}
