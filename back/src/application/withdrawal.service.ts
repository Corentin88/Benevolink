import { createHash } from 'node:crypto';
import { assertScanned } from 'src/antivirus/scan-access';
import {
  BadRequestException,
  GoneException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';
import { conflict } from 'src/utils/http-errors';
import { readCommitted } from 'src/utils/transactions';
import {
  assignment_status,
  karma_event_kind,
  karma_event_status,
  reconfirmation_status,
  user_apply_task_state,
  withdrawal_status,
} from 'prisma/generated/prisma/enums';
import {
  describeSlot,
  eventTeam,
  notify,
  slotContext,
} from 'src/notification/notify';
import { lockSlot, lockUser } from './application-guards';
import {
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_RETENTION_AFTER_REVIEW_DAYS,
  ATTACHMENT_RETENTION_DAYS,
  attachmentPurgeDate,
  hoursBefore,
  isLateWithdrawal,
  safeFileName,
  sniffAttachmentType,
} from './application-rules';
import {
  ReviewWithdrawalDto,
  WithdrawAssignmentDto,
} from './dto/application.dto';
import { ENGAGED_ASSIGNMENT_STATUSES } from 'src/task/task-view';
import { KarmaService } from 'src/karma/karma.service';

/** Fichier reçu par multer (stockage mémoire) : seuls les champs utiles. */
export interface UploadedJustification {
  originalname?: string;
  size: number;
  buffer: Buffer;
}

/**
 * Désistements des bénévoles (lot 4a) : effet immédiat (place libérée), examen par l'équipe à
 * 48 h ou moins avec justificatif facultatif (antivirus, conservation limitée), pénalité de
 * karma réconciliée dans la transaction d'examen. Verrous : voir application-guards.
 */
@Injectable()
export class WithdrawalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly resourceAccess: ResourceAccessService,
    private readonly karma: KarmaService,
  ) {}

  /**
   * Désistement : effet immédiat (affectation annulée, place libérée, historique conservé).
   * Plus de 48 h avant le début : libre. 48 h ou moins : examen par l'organisateur (motif,
   * justificatif facultatif) et événement de karma `late_withdrawal` en attente de décision.
   */
  async withdrawAssignment(
    id: number,
    dto: WithdrawAssignmentDto,
    user: AuthUser,
  ) {
    const head = await this.prisma.task_assign.findUnique({
      where: { id },
      select: { user_id: true, slot_id: true, task_id: true },
    });
    if (!head || head.user_id !== user.userId || !head.slot_id)
      throw new NotFoundException('Mission introuvable');
    const slotId = head.slot_id;
    const now = new Date();

    const withdrawalId = await readCommitted(this.prisma, async (tx) => {
      await lockSlot(tx, head.task_id, slotId, 'share');
      await tx.$queryRaw`SELECT id FROM task_assign WHERE id = ${id} FOR UPDATE`;
      await lockUser(tx, user.userId);
      const assignment = await tx.task_assign.findUniqueOrThrow({
        where: { id },
        select: {
          status: true,
          withdrawal: { select: { id: true } },
          slot: { select: { start: true } },
        },
      });
      if (assignment.withdrawal) return assignment.withdrawal.id; // idempotent
      if (!ENGAGED_ASSIGNMENT_STATUSES.includes(assignment.status))
        throw conflict('Cette mission n’est plus active.', 'ASSIGNMENT_CLOSED');
      const start = assignment.slot!.start;
      if (start.getTime() <= now.getTime())
        throw conflict(
          'Cette mission a commencé : un désistement n’est plus possible ici, contactez l’organisateur.',
          'MISSION_STARTED',
        );
      const late = isLateWithdrawal(start, now);

      await tx.task_assign.update({
        where: { id },
        data: {
          status: assignment_status.cancelled,
          active_slot_id: null,
          cancelled_at: now,
          cancel_reason: late
            ? 'Désistement tardif du bénévole (48 h ou moins)'
            : 'Désistement du bénévole',
        },
      });
      await tx.assignment_reconfirmation.updateMany({
        where: { assignment_id: id, status: reconfirmation_status.pending },
        data: {
          status: reconfirmation_status.cancelled,
          response_note: 'Désistement du bénévole',
        },
      });
      await tx.user_apply_task.updateMany({
        where: {
          user_id: user.userId,
          slot_id: slotId,
          state: user_apply_task_state.accept,
        },
        data: {
          state: user_apply_task_state.withdrawn,
          withdrawn_at: now,
          active_slot_id: null,
        },
      });
      const withdrawal = await tx.assignment_withdrawal.create({
        data: {
          assignment_id: id,
          user_id: user.userId,
          slot_id: slotId,
          withdrawn_at: now,
          hours_before: hoursBefore(start, now),
          late,
          reason: dto.reason || null,
          status: late
            ? withdrawal_status.pending_review
            : withdrawal_status.not_required,
        },
        select: { id: true },
      });
      if (late) {
        const ctx = await slotContext(tx, slotId);
        if (ctx)
          await notify(
            tx,
            (await eventTeam(tx, ctx.eventId, { delegates: true })).map(
              (userId) => ({
                userId,
                kind: 'late_withdrawal_review' as const,
                title: 'Désistement tardif à examiner',
                body: `Un bénévole s’est désisté à 48 h ou moins du début : ${describeSlot(ctx)}. La place est libérée.`,
                link: `/event/${ctx.eventId}/candidatures`,
                resourceType: 'withdrawal',
                resourceId: withdrawal.id,
                eventId: ctx.eventId,
                dedupeKey: `withdrawal:${withdrawal.id}`,
              }),
            ),
            user.userId,
          );
      }
      if (late)
        await tx.karma_event.create({
          data: {
            user_id: user.userId,
            kind: karma_event_kind.late_withdrawal,
            slot_id: slotId,
            assignment_id: id,
            withdrawal_id: withdrawal.id,
          },
        });
      // Un remplacement de dernière minute non effectué n'ouvre droit à aucun bonus
      await tx.karma_event.updateMany({
        where: {
          assignment_id: id,
          kind: karma_event_kind.late_replacement,
          status: karma_event_status.pending,
        },
        data: {
          status: karma_event_status.dismissed,
          decided_at: now,
          note: 'Désistement avant la mission',
        },
      });
      return withdrawal.id;
    });
    return this.withdrawalView(withdrawalId);
  }

  /** Justificatif d'un désistement tardif : PDF / PNG / JPEG, 2 Mo, type vérifié au contenu. */
  async addAttachment(
    withdrawalId: number,
    file: UploadedJustification | undefined,
    user: AuthUser,
  ) {
    const withdrawal = await this.prisma.assignment_withdrawal.findUnique({
      where: { id: withdrawalId },
      select: { user_id: true, late: true, status: true },
    });
    if (!withdrawal || withdrawal.user_id !== user.userId)
      throw new NotFoundException('Désistement introuvable');
    if (
      !withdrawal.late ||
      withdrawal.status !== withdrawal_status.pending_review
    )
      throw conflict(
        'Un justificatif n’est utile que pour un désistement tardif en cours d’examen.',
        'ATTACHMENT_NOT_EXPECTED',
      );
    if (!file?.buffer?.length)
      throw new BadRequestException('Fichier manquant');
    if (
      file.size > ATTACHMENT_MAX_BYTES ||
      file.buffer.length > ATTACHMENT_MAX_BYTES
    )
      throw new BadRequestException('Fichier trop volumineux (2 Mo maximum).');
    const mime = sniffAttachmentType(file.buffer);
    if (!mime)
      throw new BadRequestException(
        'Format refusé : PDF, PNG ou JPEG uniquement.',
      );
    const now = new Date();
    const data = {
      file_name: safeFileName(file.originalname, mime),
      mime_type: mime,
      size: file.buffer.length,
      sha256: createHash('sha256').update(file.buffer).digest('hex'),
      data: new Uint8Array(file.buffer),
      created_at: now,
      purge_after: attachmentPurgeDate(now, ATTACHMENT_RETENTION_DAYS),
      purged_at: null,
      // Lot 7g : quarantaine jusqu'au verdict antivirus
      scan_status: 'pending' as const,
      scan_attempts: 0,
      next_scan_at: null,
      scanned_at: null,
    };
    await this.prisma.withdrawal_attachment.upsert({
      where: { withdrawal_id: withdrawalId },
      create: { withdrawal_id: withdrawalId, ...data },
      update: data,
    });
    return this.withdrawalView(withdrawalId);
  }

  /** Lecture du justificatif : le bénévole concerné ou l'équipe de l'événement uniquement. */
  async getAttachment(withdrawalId: number, user: AuthUser) {
    const w = await this.prisma.assignment_withdrawal.findUnique({
      where: { id: withdrawalId },
      select: {
        user_id: true,
        slot: { select: { task: { select: { event_id: true } } } },
        attachment: {
          select: {
            scan_status: true,
            file_name: true,
            mime_type: true,
            data: true,
            purged_at: true,
          },
        },
      },
    });
    if (!w) throw new NotFoundException('Justificatif introuvable');
    if (w.user_id !== user.userId)
      await this.resourceAccess.assertCanManageEvent(
        w.slot.task.event_id,
        user,
        'applications',
      );
    if (!w.attachment) throw new NotFoundException('Justificatif introuvable');
    if (w.attachment.purged_at || !w.attachment.data)
      throw new GoneException(
        w.attachment.scan_status === 'infected'
          ? 'Ce justificatif a été supprimé pour des raisons de sécurité.'
          : 'Ce justificatif a été supprimé (durée de conservation écoulée).',
      );
    assertScanned(w.attachment.scan_status);
    return {
      fileName: w.attachment.file_name,
      mimeType: w.attachment.mime_type,
      data: Buffer.from(w.attachment.data),
    };
  }

  /**
   * Examen d'un désistement tardif par l'équipe de l'événement : motif justifié ou non, pénalité
   * applicable ou non. Trace la décision sur l'événement de karma, sans calculer de note.
   */
  async reviewWithdrawal(id: number, dto: ReviewWithdrawalDto, user: AuthUser) {
    const w = await this.prisma.assignment_withdrawal.findUnique({
      where: { id },
      select: {
        user_id: true,
        slot: { select: { task: { select: { event_id: true } } } },
      },
    });
    if (!w) throw new NotFoundException('Désistement introuvable');
    await this.resourceAccess.assertCanManageEvent(
      w.slot.task.event_id,
      user,
      'applications',
    );
    if (w.user_id === user.userId)
      throw conflict(
        'Vous ne pouvez pas examiner votre propre désistement.',
        'SELF_REVIEW',
      );
    const now = new Date();
    const penalty = dto.justified ? false : dto.penaltyApplicable === true;
    await readCommitted(this.prisma, async (tx) => {
      await this.karma.lockVolunteer(tx, w.user_id);
      const { count } = await tx.assignment_withdrawal.updateMany({
        where: { id, status: withdrawal_status.pending_review },
        data: {
          status: dto.justified
            ? withdrawal_status.justified
            : withdrawal_status.unjustified,
          penalty_applicable: penalty,
          reviewed_by_id: user.userId,
          reviewed_at: now,
          review_note: dto.note || null,
        },
      });
      if (count === 0)
        throw conflict(
          'Ce désistement n’est pas (ou plus) en attente d’examen.',
          'WITHDRAWAL_NOT_PENDING',
        );
      await tx.karma_event.updateMany({
        where: {
          withdrawal_id: id,
          kind: karma_event_kind.late_withdrawal,
          status: karma_event_status.pending,
        },
        data: {
          status: penalty
            ? karma_event_status.confirmed
            : karma_event_status.dismissed,
          decided_by_id: user.userId,
          decided_at: now,
        },
      });
      // Lot 6a : pénalité retenue (−5) ou aucune, dans la même transaction
      await this.karma.reconcileVolunteer(tx, w.user_id, w.slot.task.event_id);
      // Conservation minimale : justificatif effacé au plus tard 30 jours après l'examen
      const purge = attachmentPurgeDate(
        now,
        ATTACHMENT_RETENTION_AFTER_REVIEW_DAYS,
      );
      await tx.withdrawal_attachment.updateMany({
        where: { withdrawal_id: id, purge_after: { gt: purge } },
        data: { purge_after: purge },
      });
    });
    return this.withdrawalView(id);
  }

  /** Justificatifs arrivés à échéance : contenu effacé, métadonnées conservées. */
  async purgeAttachments(now = new Date()): Promise<number> {
    const { count } = await this.prisma.withdrawal_attachment.updateMany({
      where: { purge_after: { lte: now }, purged_at: null },
      data: { data: null, purged_at: now },
    });
    return count;
  }

  // ---------------------------------------------------------------------------------------------
  // Outils internes
  // ---------------------------------------------------------------------------------------------

  private async withdrawalView(id: number) {
    return this.prisma.assignment_withdrawal.findUniqueOrThrow({
      where: { id },
      select: {
        id: true,
        assignment_id: true,
        late: true,
        hours_before: true,
        status: true,
        reason: true,
        withdrawn_at: true,
        review_note: true,
        penalty_applicable: true,
        attachment: {
          select: {
            scan_status: true,
            file_name: true,
            mime_type: true,
            size: true,
            purged_at: true,
          },
        },
      },
    });
  }
}
