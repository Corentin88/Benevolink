import { Controller, Get } from '@nestjs/common';
import { Public } from 'src/utils/decorators/public-decorators';

/**
 * Vivacité du serveur HTTP (contrôle de santé Docker) : 200 et `{ status: 'ok' }` dès que l'API
 * répond. Public, sans accès à la base ni information de version ou de configuration. Ce n'est
 * pas un contrôle de disponibilité des dépendances (MariaDB, SMTP, antivirus).
 */
@Controller('health')
export class HealthController {
  @Public()
  @Get()
  check() {
    return { status: 'ok' };
  }
}
