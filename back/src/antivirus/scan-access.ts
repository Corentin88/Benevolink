import { ConflictException, GoneException } from '@nestjs/common';
import type { attachment_scan_status } from 'prisma/generated/prisma/enums';

/**
 * Lot 7g : un justificatif n'est servi qu'analysé sain (`clean`) ou déposé avant l'antivirus
 * (`legacy`, règles d'accès antérieures). En quarantaine : 409 ; refusé : 410 (contenu effacé).
 */
export function assertScanned(status: attachment_scan_status) {
  if (status === 'clean' || status === 'legacy') return;
  if (status === 'pending')
    throw new ConflictException({
      statusCode: 409,
      message:
        'Analyse antivirus en cours : le justificatif sera disponible dans quelques instants.',
      code: 'ATTACHMENT_SCANNING',
    });
  throw new GoneException({
    statusCode: 410,
    message:
      status === 'infected'
        ? 'Justificatif refusé par l’analyse antivirus et supprimé.'
        : 'Justificatif non analysable, supprimé. Un nouveau dépôt est possible.',
    code:
      status === 'infected' ? 'ATTACHMENT_INFECTED' : 'ATTACHMENT_SCAN_FAILED',
  });
}
