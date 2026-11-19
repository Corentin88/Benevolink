import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import { notify } from 'src/notification/notify';
import { AntivirusUnavailableError } from './clamd';
import {
  AntivirusService,
  SCAN_GIVE_UP_MS,
  nextScanDelay,
} from './antivirus.service';

const TICK_MS = 15_000;
const BATCH = 5;

/**
 * Lot 7g — analyse antivirus des justificatifs (désistements tardifs, contestations de
 * présence), stockés en base (lot 4a/4c) : en quarantaine (`pending`) jusqu'au verdict, jamais
 * servis avant. Sain → `clean` ; détecté → contenu effacé (`infected`) ; analyse impossible
 * pendant 24 h → contenu effacé (`failed`). Le déposant est informé. Aucune sanction.
 * Justificatifs antérieurs au 7g (`legacy`) : jamais analysés rétroactivement.
 */
@Injectable()
export class JustificationScanService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(JustificationScanService.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly antivirus: AntivirusService,
  ) {}

  onModuleInit() {
    if (process.env.JEST_WORKER_ID !== undefined) return;
    this.timer = setInterval(() => void this.tick(), TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick() {
    if (this.running) return;
    this.running = true;
    try {
      await this.processDue();
    } catch {
      this.logger.warn('Analyse des justificatifs interrompue');
    } finally {
      this.running = false;
    }
  }

  async processDue(now = new Date()) {
    const rows = await this.prisma.withdrawal_attachment.findMany({
      where: {
        scan_status: 'pending',
        purged_at: null,
        OR: [{ next_scan_at: null }, { next_scan_at: { lte: now } }],
      },
      orderBy: { id: 'asc' },
      take: BATCH,
      select: {
        id: true,
        data: true,
        created_at: true,
        scan_attempts: true,
        withdrawal: { select: { user_id: true } },
        claim: { select: { user_id: true } },
      },
    });
    const result = { clean: 0, infected: 0, retried: 0, failed: 0 };
    for (const row of rows) {
      const owner = row.withdrawal?.user_id ?? row.claim?.user_id ?? null;
      const guard = {
        id: row.id,
        scan_status: 'pending' as const,
        scan_attempts: row.scan_attempts,
      };
      if (!row.data) continue;
      try {
        const verdict = await this.antivirus.scan(Buffer.from(row.data));
        if (verdict.status === 'clean') {
          await this.prisma.withdrawal_attachment.updateMany({
            where: guard,
            data: {
              scan_status: 'clean',
              scanned_at: new Date(),
              scan_attempts: { increment: 1 },
            },
          });
          result.clean++;
        } else {
          await this.finishRejected(guard, owner, 'infected');
          result.infected++;
        }
      } catch (e) {
        if (!(e instanceof AntivirusUnavailableError)) throw e;
        const attempts = row.scan_attempts + 1;
        if (now.getTime() - row.created_at.getTime() >= SCAN_GIVE_UP_MS) {
          await this.finishRejected(guard, owner, 'failed');
          result.failed++;
        } else {
          await this.prisma.withdrawal_attachment.updateMany({
            where: guard,
            data: {
              scan_attempts: attempts,
              next_scan_at: new Date(now.getTime() + nextScanDelay(attempts)),
            },
          });
          result.retried++;
        }
      }
    }
    return result;
  }

  private async finishRejected(
    guard: { id: number; scan_status: 'pending'; scan_attempts: number },
    owner: number | null,
    status: 'infected' | 'failed',
  ) {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.withdrawal_attachment.updateMany({
        where: guard,
        data: {
          scan_status: status,
          data: null,
          purged_at: new Date(),
          scanned_at: new Date(),
          scan_attempts: { increment: 1 },
        },
      });
      if (count === 0 || owner === null) return;
      await notify(tx, [
        {
          userId: owner,
          kind: 'attachment_rejected',
          title: 'Justificatif refusé',
          body:
            status === 'infected'
              ? 'Votre justificatif a été refusé par l’analyse antivirus et supprimé. Vous pouvez en déposer un autre.'
              : 'Votre justificatif n’a pas pu être analysé et a été supprimé. Vous pouvez en déposer un autre.',
          link: '/mes-candidatures',
          resourceType: 'withdrawal_attachment',
          resourceId: guard.id,
          eventId: null,
          dedupeKey: `attachment-rejected:justification:${guard.id}:${guard.scan_attempts}`,
          email: false,
        },
      ]);
    });
  }
}
