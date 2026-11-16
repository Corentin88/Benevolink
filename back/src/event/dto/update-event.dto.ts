import { PartialType } from '@nestjs/mapped-types';
import { CreateEventDto } from './create-event.dto';

/**
 * Modification d'un événement. Le statut n'est jamais modifiable ici : il évolue uniquement
 * par les actions dédiées (publication, annulation, clôture) ou automatiquement (début / fin).
 */
export class UpdateEventDto extends PartialType(CreateEventDto) {}
