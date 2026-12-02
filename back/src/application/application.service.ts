import { assertNotExcluded } from 'src/chat/exclusion';
import { createHash } from 'node:crypto';
import { assertScanned } from 'src/antivirus/scan-access';
import {
  BadRequestException,
  GoneException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import type { Prisma } from 'prisma/generated/prisma/client';
import {
  assignment_status,
  event_status,
  karma_event_kind,
  karma_event_status,
  organization_status,
  reconfirmation_status,
  task_slot_status,
  user_apply_task_state,
  waitlist_offer_status,
  withdrawal_status,
} from 'prisma/generated/prisma/enums';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';
import { LISTED_EVENT_STATUSES } from 'src/event/event-rules';
import {
  CONFIRMED_ASSIGNMENT_STATUSES,
  ENGAGED_ASSIGNMENT_STATUSES,
  SEAT_HOLDING,
} from 'src/task/task-view';
import { conflict } from 'src/utils/http-errors';
import { displayName } from 'src/user/display-name';
import { readCommitted } from 'src/utils/transactions';
import { KarmaService } from 'src/karma/karma.service';
import { KARMA_SCALE } from 'src/karma/karma-rules';
import { ReviewService } from 'src/review/review.service';
import {
  describeSlot,
  eventTeam,
  notify,
  slotContext,
} from 'src/notification/notify';
import {
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_RETENTION_AFTER_REVIEW_DAYS,
  ATTACHMENT_RETENTION_DAYS,
  attachmentPurgeDate,
  freeSeats,
  hoursBefore,
  isLateWithdrawal,
  offerExpiry,
  safeFileName,
  sniffAttachmentType,
} from './application-rules';
import {
  relevantExperience,
  volunteerHighlights,
} from 'src/badge/badge.service';
import {
  ApplyDto,
  DecideApplicationDto,
  OfferSeatDto,
  ReviewWithdrawalDto,
  WithdrawAssignmentDto,
} from './dto/application.dto';

type Tx = Prisma.TransactionClient;

/** Fichier reçu par multer (stockage mémoire) : seuls les champs utiles. */
export interface UploadedJustification {
  originalname?: string;
  size: number;
  buffer: Buffer;
}

/** Candidature encore « active » sur un créneau (au plus une par bénévole, unicité en base). */
const LIVE_APPLICATION_STATES: user_apply_task_state[] = [
  user_apply_task_state.in_progress,
  user_apply_task_state.waitlisted,
  user_apply_task_state.accept,
];

const SLOT_CONTEXT = {
  id: true,
  start: true,
  end: true,
  capacity: true,
  status: true,
  task: {
    select: {
      id: true,
      name: true,
      event: {
        select: {
          id: true,
          name: true,
          status: true,
          timezone: true,
          organization: { select: { status: true } },
        },
      },
    },
  },
} satisfies Prisma.task_slotSelect;

const isUniqueViolation = (e: unknown) =>
  typeof e === 'object' &&
  e !== null &&
  (e as { code?: string }).code === 'P2002';

/**
 * Candidatures, liste d'attente et désistements des bénévoles (lot 4a, BL-CAND-01..05).
 *
 * Garanties :
 *  - candidature uniquement sur un événement publié / en cours, association active, créneau
 *    ouvert et à venir, adresse e-mail vérifiée ;
 *  - au plus une candidature active et un engagement non annulé par (bénévole, créneau) :
 *    contrôle sous verrou ET index unique en base (`active_slot_id`) ;
 *  - une candidature n'occupe aucune place (BL-CAND-02) ; une proposition à la liste d'attente
 *    réserve la place jusqu'à la réponse ; seule l'acceptation explicite crée l'affectation ;
 *  - jamais deux missions confirmées qui se chevauchent (BL-TASK-02), tous événements confondus ;
 *  - aucune affectation confirmée sans validation de l'organisateur : la candidature attend sa
 *    décision (lot 4b) ; la proposition d'une place, faite par l'équipe, vaut validation ;
 *  - désistement immédiat (place libérée), examen par l'organisateur à 48 h ou moins ;
 *  - événements de karma tracés sans calcul de note.
 *
 * Verrous (même ordre que le lot 3) : tâche (partagé) → créneau → candidature / affectation →
 * compte du bénévole → proposition / reconfirmation. Transactions READ COMMITTED.
 */
@Injectable()
export class ApplicationService {
  private readonly logger = new Logger(ApplicationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly resourceAccess: ResourceAccessService,
    private readonly karma: KarmaService,
  ) {}

  // ---------------------------------------------------------------------------------------------
  // Candidature
  // ---------------------------------------------------------------------------------------------

  async apply(slotId: number, dto: ApplyDto, user: AuthUser) {
    await this.resourceAccess.assertEmailVerified(user);
    const slot = await this.loadSlot(slotId);
    this.assertOpenForApplications(slot);
    const now = new Date();

    try {
      const id = await readCommitted(this.prisma, async (tx) => {
        await this.lockSlot(tx, slot.task.id, slotId, 'share');
        await this.lockUser(tx, user.userId);
        // Lot 7h : exclusion sous verrou de la tâche (sérialisée avec l'exclusion)
        await assertNotExcluded(tx, slot.task.event.id, user.userId);
        // C2 : créneau RELU sous verrou (annulation, fermeture des inscriptions, capacité ou
        // horaires modifiés pendant l'attente du verrou) ; la lecture d'avant ne sert qu'au
        // refus rapide sans transaction
        const current = await this.loadSlot(slotId, tx);
        this.assertOpenForApplications(current);
        await this.assertNoDuplicate(tx, slotId, user.userId);
        await this.assertNoOverlap(tx, user.userId, current);

        const seats = await this.seats(tx, slotId, current.capacity);
        const full = seats.free === 0;
        if (full && !dto.waitlist)
          throw conflict(
            'Ce créneau est complet : vous pouvez rejoindre sa liste d’attente.',
            'SLOT_FULL',
          );
        const created = await tx.user_apply_task.create({
          data: {
            task_id: slot.task.id,
            slot_id: slotId,
            user_id: user.userId,
            state: full
              ? user_apply_task_state.waitlisted
              : user_apply_task_state.in_progress,
            waitlisted_at: full ? now : null,
            message: dto.message || null,
            active_slot_id: slotId,
            slot_task: [],
          },
          select: { id: true },
        });
        // Candidature à décider : l'équipe est prévenue (pas pour une liste d'attente)
        if (!full) {
          const ctx = await slotContext(tx, slotId);
          if (ctx)
            await notify(
              tx,
              (await eventTeam(tx, ctx.eventId, { delegates: true })).map(
                (userId) => ({
                  userId,
                  kind: 'application_received',
                  title: 'Nouvelle candidature',
                  body: `Une candidature attend votre décision : ${describeSlot(ctx)}.`,
                  link: `/event/${ctx.eventId}/candidatures`,
                  resourceType: 'application',
                  resourceId: created.id,
                  eventId: ctx.eventId,
                  dedupeKey: `application:${created.id}:received`,
                }),
              ),
              user.userId,
            );
        }
        return created.id;
      });
      return this.applicationView(id);
    } catch (e) {
      if (isUniqueViolation(e))
        throw conflict(
          'Vous avez déjà une candidature active sur ce créneau.',
          'ALREADY_APPLIED',
        );
      throw e;
    }
  }

  /** Retrait d'une candidature en attente ou en liste d'attente (BL-CAND-04). */
  async withdrawApplication(id: number, user: AuthUser) {
    const head = await this.prisma.user_apply_task.findUnique({
      where: { id },
      select: {
        user_id: true,
        slot_id: true,
        task_id: true,
      },
    });
    if (!head || head.user_id !== user.userId || !head.slot_id)
      throw new NotFoundException('Candidature introuvable');
    const now = new Date();
    await readCommitted(this.prisma, async (tx) => {
      await this.lockSlot(tx, head.task_id, head.slot_id!, 'share');
      await tx.$queryRaw`SELECT id FROM user_apply_task WHERE id = ${id} FOR UPDATE`;
      await this.lockUser(tx, user.userId);
      const app = await tx.user_apply_task.findUniqueOrThrow({
        where: { id },
        select: { state: true },
      });
      if (app.state === user_apply_task_state.withdrawn) return; // idempotent
      if (app.state === user_apply_task_state.accept)
        throw conflict(
          'Cette candidature a été acceptée : signalez plutôt un désistement de la mission.',
          'USE_ASSIGNMENT_WITHDRAWAL',
        );
      if (
        app.state !== user_apply_task_state.in_progress &&
        app.state !== user_apply_task_state.waitlisted
      )
        throw conflict(
          'Cette candidature est déjà close.',
          'APPLICATION_CLOSED',
        );
      await tx.user_apply_task.update({
        where: { id },
        data: {
          state: user_apply_task_state.withdrawn,
          withdrawn_at: now,
          active_slot_id: null,
        },
      });
      await tx.waitlist_offer.updateMany({
        where: { application_id: id, status: waitlist_offer_status.pending },
        data: { status: waitlist_offer_status.cancelled, responded_at: now },
      });
      await tx.assignment_reconfirmation.updateMany({
        where: { application_id: id, status: reconfirmation_status.pending },
        data: {
          status: reconfirmation_status.cancelled,
          response_note: 'Candidature retirée',
        },
      });
    });
    return this.applicationView(id);
  }

  // ---------------------------------------------------------------------------------------------
  // Désistement d'une affectation
  // ---------------------------------------------------------------------------------------------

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
      await this.lockSlot(tx, head.task_id, slotId, 'share');
      await tx.$queryRaw`SELECT id FROM task_assign WHERE id = ${id} FOR UPDATE`;
      await this.lockUser(tx, user.userId);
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
        'Ce justificatif a été supprimé (durée de conservation écoulée).',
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

  // ---------------------------------------------------------------------------------------------
  // Liste d'attente
  // ---------------------------------------------------------------------------------------------

  /** Liste d'attente ordonnée d'un créneau (équipe de l'événement). */
  async waitlist(slotId: number, user: AuthUser) {
    const slot = await this.loadSlot(slotId);
    await this.resourceAccess.assertCanManageEvent(
      slot.task.event.id,
      user,
      'applications',
    );
    const [seats, rows] = await Promise.all([
      this.seats(this.prisma, slotId, slot.capacity),
      this.prisma.user_apply_task.findMany({
        where: { slot_id: slotId, state: user_apply_task_state.waitlisted },
        orderBy: [{ waitlisted_at: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          waitlisted_at: true,
          message: true,
          user: {
            select: {
              id: true,
              deleted_at: true,
              profil: {
                select: { first_name: true, last_name: true },
                take: 1,
              },
            },
          },
          offers: {
            orderBy: { id: 'desc' },
            take: 1,
            select: { id: true, status: true, expires_at: true },
          },
        },
      }),
    ]);
    return {
      slotId,
      capacity: slot.capacity,
      ...seats,
      entries: rows.map((r, index) => ({
        applicationId: r.id,
        position: index + 1,
        waitlistedAt: r.waitlisted_at,
        message: r.message,
        volunteer: { id: r.user.id, name: displayName(r.user) },
        lastOffer: r.offers[0] ?? null,
      })),
    };
  }

  /**
   * Propose une place libre à un bénévole en liste d'attente (équipe de l'événement) : le
   * premier dans l'ordre sans proposition expirée, ou la candidature désignée. La place est
   * réservée jusqu'à la réponse ou l'expiration ; ce n'est pas encore une affectation.
   */
  async offerSeat(slotId: number, dto: OfferSeatDto, user: AuthUser) {
    const slot = await this.loadSlot(slotId);
    await this.resourceAccess.assertCanManageEvent(
      slot.task.event.id,
      user,
      'applications',
    );
    this.assertSlotActive(slot);
    const now = new Date();
    const offerId = await readCommitted(this.prisma, async (tx) => {
      await this.lockSlot(tx, slot.task.id, slotId, 'update');
      const seats = await this.seats(tx, slotId, slot.capacity);
      if (seats.free === 0)
        throw conflict(
          'Aucune place libre sur ce créneau (places occupées ou déjà proposées).',
          'NO_FREE_SEAT',
        );
      const candidates = await tx.user_apply_task.findMany({
        where: {
          slot_id: slotId,
          state: user_apply_task_state.waitlisted,
          ...(dto.applicationId
            ? { id: dto.applicationId }
            : {
                offers: {
                  none: {
                    status: {
                      in: [
                        waitlist_offer_status.pending,
                        waitlist_offer_status.expired,
                      ],
                    },
                  },
                },
              }),
        },
        orderBy: [{ waitlisted_at: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          user_id: true,
          offers: { where: { status: waitlist_offer_status.pending } },
        },
        take: 1,
      });
      const target = candidates[0];
      if (!target)
        throw conflict(
          dto.applicationId
            ? 'Cette candidature n’est pas en liste d’attente sur ce créneau.'
            : 'Aucun bénévole en attente à qui proposer la place.',
          'NO_WAITLIST_CANDIDATE',
        );
      // Lot 7a : un co-organisateur en liste d'attente ne se propose jamais une place
      if (target.user_id === user.userId)
        throw conflict(
          'Vous ne pouvez pas vous proposer une place : un autre membre de l’équipe doit le faire.',
          'SELF_DECISION',
        );
      if (target.offers.length > 0)
        throw conflict(
          'Une proposition est déjà en cours pour ce bénévole.',
          'OFFER_ALREADY_PENDING',
        );
      await tx.$queryRaw`SELECT id FROM user_apply_task WHERE id = ${target.id} FOR UPDATE`;
      const offer = await tx.waitlist_offer.create({
        data: {
          application_id: target.id,
          slot_id: slotId,
          offered_by_id: user.userId,
          offered_at: now,
          expires_at: offerExpiry(slot.start, now),
        },
        select: { id: true },
      });
      const ctx = await slotContext(tx, slotId);
      if (ctx)
        await notify(
          tx,
          [
            {
              userId: target.user_id,
              kind: 'waitlist_offer',
              title: 'Une place vous est proposée',
              body: `Une place s’est libérée : ${describeSlot(ctx)}. Acceptez-la ou refusez-la avant l’échéance.`,
              link: '/mes-candidatures',
              resourceType: 'waitlist_offer',
              resourceId: offer.id,
              eventId: ctx.eventId,
              dedupeKey: `offer:${offer.id}`,
            },
          ],
          user.userId,
        );
      return offer.id;
    });
    return this.prisma.waitlist_offer.findUniqueOrThrow({
      where: { id: offerId },
      select: {
        id: true,
        application_id: true,
        status: true,
        offered_at: true,
        expires_at: true,
      },
    });
  }

  /**
   * Acceptation explicite d'une place proposée : crée l'affectation active, après contrôle
   * des chevauchements et de la capacité. À 48 h ou moins du début : événement
   * `late_replacement` en attente (bonus seulement après participation confirmée).
   */
  async acceptOffer(offerId: number, user: AuthUser) {
    const head = await this.offerHead(offerId, user);
    const now = new Date();
    try {
      await readCommitted(this.prisma, async (tx) => {
        await this.lockSlot(tx, head.slot.task_id, head.slot_id, 'update');
        await tx.$queryRaw`SELECT id FROM user_apply_task WHERE id = ${head.application_id} FOR UPDATE`;
        await this.lockUser(tx, user.userId);
        await tx.$queryRaw`SELECT id FROM waitlist_offer WHERE id = ${offerId} FOR UPDATE`;
        const offer = await tx.waitlist_offer.findUniqueOrThrow({
          where: { id: offerId },
          select: {
            status: true,
            expires_at: true,
            application: { select: { state: true } },
          },
        });
        if (offer.status === waitlist_offer_status.accepted) return; // idempotent
        this.assertOfferOpen(offer, now);
        const slot = await this.loadSlot(head.slot_id, tx);
        this.assertSlotActive(slot);
        await this.assertNoOverlap(tx, user.userId, slot);
        // La place réservée par cette proposition est comptée dans « offered »
        const seats = await this.seats(tx, head.slot_id, slot.capacity);
        if (seats.held + seats.offered > slot.capacity)
          throw conflict('Ce créneau est complet.', 'SLOT_FULL');

        const assignment = await tx.task_assign.create({
          data: {
            task_id: slot.task.id,
            slot_id: head.slot_id,
            user_id: user.userId,
            status: assignment_status.active,
            active_slot_id: head.slot_id,
            slot_task: [],
          },
          select: { id: true },
        });
        await tx.waitlist_offer.update({
          where: { id: offerId },
          data: { status: waitlist_offer_status.accepted, responded_at: now },
        });
        await tx.user_apply_task.update({
          where: { id: head.application_id },
          data: { state: user_apply_task_state.accept, decided_at: now },
        });
        if (isLateWithdrawal(slot.start, now))
          await tx.karma_event.create({
            data: {
              user_id: user.userId,
              kind: karma_event_kind.late_replacement,
              slot_id: head.slot_id,
              assignment_id: assignment.id,
              offer_id: offerId,
              note: 'Place acceptée à 48 h ou moins du début ; bonus après participation confirmée',
            },
          });
      });
    } catch (e) {
      if (isUniqueViolation(e))
        throw conflict(
          'Vous êtes déjà affecté à ce créneau.',
          'ALREADY_ASSIGNED',
        );
      throw e;
    }
    return this.offerView(offerId);
  }

  /** Refus d'une place proposée : le bénévole quitte la liste d'attente de ce créneau [PROPOSÉ V1]. */
  async declineOffer(offerId: number, user: AuthUser) {
    const head = await this.offerHead(offerId, user);
    const now = new Date();
    await readCommitted(this.prisma, async (tx) => {
      await this.lockSlot(tx, head.slot.task_id, head.slot_id, 'share');
      await tx.$queryRaw`SELECT id FROM user_apply_task WHERE id = ${head.application_id} FOR UPDATE`;
      await this.lockUser(tx, user.userId);
      await tx.$queryRaw`SELECT id FROM waitlist_offer WHERE id = ${offerId} FOR UPDATE`;
      const offer = await tx.waitlist_offer.findUniqueOrThrow({
        where: { id: offerId },
        select: { status: true, expires_at: true },
      });
      if (offer.status === waitlist_offer_status.declined) return; // idempotent
      this.assertOfferOpen(offer, now);
      await tx.waitlist_offer.update({
        where: { id: offerId },
        data: { status: waitlist_offer_status.declined, responded_at: now },
      });
      await tx.user_apply_task.updateMany({
        where: {
          id: head.application_id,
          state: user_apply_task_state.waitlisted,
        },
        data: {
          state: user_apply_task_state.withdrawn,
          withdrawn_at: now,
          active_slot_id: null,
        },
      });
    });
    return this.offerView(offerId);
  }

  /** Retrait d'une proposition en attente par l'équipe : la place redevient libre, le bénévole reste en liste. */
  async cancelOffer(offerId: number, user: AuthUser) {
    const head = await this.prisma.waitlist_offer.findUnique({
      where: { id: offerId },
      select: {
        slot_id: true,
        application_id: true,
        slot: {
          select: { task_id: true, task: { select: { event_id: true } } },
        },
      },
    });
    if (!head) throw new NotFoundException('Proposition introuvable');
    await this.resourceAccess.assertCanManageEvent(
      head.slot.task.event_id,
      user,
      'applications',
    );
    const now = new Date();
    await readCommitted(this.prisma, async (tx) => {
      await this.lockSlot(tx, head.slot.task_id, head.slot_id, 'update');
      await tx.$queryRaw`SELECT id FROM user_apply_task WHERE id = ${head.application_id} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM waitlist_offer WHERE id = ${offerId} FOR UPDATE`;
      const offer = await tx.waitlist_offer.findUniqueOrThrow({
        where: { id: offerId },
        select: { status: true },
      });
      if (offer.status === waitlist_offer_status.cancelled) return; // idempotent
      if (offer.status !== waitlist_offer_status.pending)
        throw conflict(
          'Cette proposition n’est plus en attente de réponse.',
          'OFFER_CLOSED',
          { status: offer.status },
        );
      await tx.waitlist_offer.update({
        where: { id: offerId },
        data: { status: waitlist_offer_status.cancelled, responded_at: now },
      });
    });
    return this.offerView(offerId);
  }

  // ---------------------------------------------------------------------------------------------
  // Gestion organisateur (lot 4b)
  // ---------------------------------------------------------------------------------------------

  /**
   * Décision de l'équipe sur une candidature (BL-CAND-03). Acceptation : affectation confirmée
   * créée sous verrous après contrôle de l'état réel (adresse vérifiée, créneau actif, capacité
   * hors places proposées, doublon, chevauchement, reconfirmation en attente). Refus : la
   * candidature sort (y compris de la liste d'attente), sa proposition éventuelle est retirée.
   */
  async decide(id: number, dto: DecideApplicationDto, user: AuthUser) {
    const head = await this.prisma.user_apply_task.findUnique({
      where: { id },
      select: {
        user_id: true,
        slot_id: true,
        slot: {
          select: { task_id: true, task: { select: { event_id: true } } },
        },
      },
    });
    if (!head?.slot_id || !head.slot)
      throw new NotFoundException('Candidature introuvable');
    await this.resourceAccess.assertCanManageEvent(
      head.slot.task.event_id,
      user,
      'applications',
    );
    if (head.user_id === user.userId)
      throw conflict(
        'Vous ne pouvez pas décider de votre propre candidature.',
        'SELF_DECISION',
      );
    const slotId = head.slot_id;
    const accept = dto.decision === 'accept';
    const now = new Date();
    try {
      await readCommitted(this.prisma, async (tx) => {
        await this.lockSlot(
          tx,
          head.slot!.task_id,
          slotId,
          accept ? 'update' : 'share',
        );
        await tx.$queryRaw`SELECT id FROM user_apply_task WHERE id = ${id} FOR UPDATE`;
        await this.lockUser(tx, head.user_id);
        const app = await tx.user_apply_task.findUniqueOrThrow({
          where: { id },
          select: {
            state: true,
            user: { select: { email_verified_at: true, deleted_at: true } },
          },
        });
        const target = accept
          ? user_apply_task_state.accept
          : user_apply_task_state.denied;
        if (app.state === target) return; // idempotent
        if (accept) {
          if (app.state !== user_apply_task_state.in_progress)
            throw conflict(
              app.state === user_apply_task_state.waitlisted
                ? 'Ce bénévole est en liste d’attente : proposez-lui une place libérée.'
                : 'Cette candidature n’est plus en attente de décision.',
              'APPLICATION_NOT_PENDING',
              { state: app.state },
            );
          await this.assertAcceptable(tx, id, head.user_id, slotId, app.user);
          const slot = await this.loadSlot(slotId, tx);
          const seats = await this.seats(tx, slotId, slot.capacity);
          if (seats.free === 0)
            throw conflict(
              seats.offered > 0
                ? 'Créneau complet : les places restantes sont réservées par des propositions en cours.'
                : 'Créneau complet : aucune place disponible.',
              'SLOT_FULL',
              seats,
            );
          await tx.task_assign.create({
            data: {
              task_id: slot.task.id,
              slot_id: slotId,
              user_id: head.user_id,
              status: assignment_status.active,
              active_slot_id: slotId,
              slot_task: [],
            },
          });
          await tx.user_apply_task.update({
            where: { id },
            data: {
              state: user_apply_task_state.accept,
              decided_at: now,
              decided_by_id: user.userId,
              decision_note: dto.note || null,
            },
          });
          await this.notifyDecision(tx, id, head.user_id, slotId, true, user);
          return;
        }
        if (
          app.state !== user_apply_task_state.in_progress &&
          app.state !== user_apply_task_state.waitlisted
        )
          throw conflict(
            'Cette candidature n’est plus en attente de décision.',
            'APPLICATION_NOT_PENDING',
            { state: app.state },
          );
        await tx.user_apply_task.update({
          where: { id },
          data: {
            state: user_apply_task_state.denied,
            active_slot_id: null,
            decided_at: now,
            decided_by_id: user.userId,
            decision_note: dto.note || null,
          },
        });
        await tx.waitlist_offer.updateMany({
          where: { application_id: id, status: waitlist_offer_status.pending },
          data: { status: waitlist_offer_status.cancelled, responded_at: now },
        });
        await tx.assignment_reconfirmation.updateMany({
          where: { application_id: id, status: reconfirmation_status.pending },
          data: { status: reconfirmation_status.cancelled, responded_at: now },
        });
        await this.notifyDecision(tx, id, head.user_id, slotId, false, user);
      });
    } catch (e) {
      if (isUniqueViolation(e))
        throw conflict(
          'Ce bénévole est déjà affecté à ce créneau.',
          'ALREADY_ASSIGNED',
        );
      throw e;
    }
    return this.applicationView(id);
  }

  /** Décision communiquée au bénévole (le motif reste consultable dans « Mes candidatures »). */
  private async notifyDecision(
    tx: Tx,
    applicationId: number,
    volunteerId: number,
    slotId: number,
    accepted: boolean,
    actor: AuthUser,
  ) {
    const ctx = await slotContext(tx, slotId);
    if (!ctx) return;
    await notify(
      tx,
      [
        {
          userId: volunteerId,
          kind: accepted ? 'application_accepted' : 'application_denied',
          title: accepted ? 'Candidature acceptée' : 'Candidature non retenue',
          body: accepted
            ? `Votre mission est confirmée : ${describeSlot(ctx)}.`
            : `Votre candidature n’a pas été retenue : ${describeSlot(ctx)}.`,
          link: '/mes-candidatures',
          resourceType: 'application',
          resourceId: applicationId,
          eventId: ctx.eventId,
          dedupeKey: `application:${applicationId}:decision`,
        },
      ],
      actor.userId,
    );
  }

  /**
   * Vue de gestion d'un événement (équipe) : créneaux avec capacité réelle, toutes les
   * candidatures avec rang en liste d'attente, propositions, auteur des décisions et, pour les
   * candidatures en attente, les raisons qui empêcheraient de les accepter maintenant (indicatif :
   * la décision est toujours recontrôlée sous verrou).
   */
  async eventApplications(eventId: number, user: AuthUser) {
    await this.resourceAccess.assertCanManageEvent(
      eventId,
      user,
      'applications',
    );
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: { id: true, name: true, status: true, timezone: true },
    });
    if (!event) throw new NotFoundException('Événement introuvable');
    const [slots, rows] = await Promise.all([
      this.prisma.task_slot.findMany({
        where: { task: { event_id: eventId } },
        orderBy: [{ start: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          start: true,
          end: true,
          capacity: true,
          status: true,
          task: {
            select: {
              id: true,
              name: true,
              task_skill_category: {
                select: { skill_CATEGORY_NAME: true },
              },
            },
          },
          _count: {
            select: {
              task_assign: { where: SEAT_HOLDING },
              waitlist_offers: {
                where: { status: waitlist_offer_status.pending },
              },
            },
          },
        },
      }),
      this.prisma.user_apply_task.findMany({
        where: { slot: { task: { event_id: eventId } } },
        orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          slot_id: true,
          state: true,
          message: true,
          created_at: true,
          waitlisted_at: true,
          decided_at: true,
          withdrawn_at: true,
          decision_note: true,
          decided_by: {
            select: {
              id: true,
              deleted_at: true,
              profil: {
                select: { first_name: true, last_name: true },
                take: 1,
              },
            },
          },
          user: {
            select: {
              id: true,
              email_verified_at: true,
              deleted_at: true,
              profil: {
                select: { first_name: true, last_name: true },
                take: 1,
              },
              user_skill: { select: { skill_name: true } },
            },
          },
          offers: {
            orderBy: { id: 'desc' },
            select: {
              id: true,
              status: true,
              offered_at: true,
              expires_at: true,
              responded_at: true,
            },
          },
          reconfirmations: {
            where: { status: reconfirmation_status.pending },
            select: { id: true },
          },
        },
      }),
    ]);

    const slotViews = slots.map((s) => {
      const held = s._count.task_assign;
      const offered = s._count.waitlist_offers;
      return {
        id: s.id,
        start: s.start,
        end: s.end,
        capacity: s.capacity,
        status: s.status,
        task: {
          id: s.task.id,
          name: s.task.name,
          /** Catégorie(s) de mission : identifiants stables du catalogue */
          categories: s.task.task_skill_category.map(
            (c) => c.skill_CATEGORY_NAME,
          ),
        },
        held,
        offered,
        free: freeSeats(s.capacity, held, offered),
      };
    });
    const slotById = new Map(slotViews.map((s) => [s.id, s]));

    // Contraintes des bénévoles en attente de décision : missions confirmées et reconfirmations
    const pendingUsers = [
      ...new Set(
        rows
          .filter((r) => r.state === user_apply_task_state.in_progress)
          .map((r) => r.user.id),
      ),
    ];
    const [busy, pendingReconf] = pendingUsers.length
      ? await Promise.all([
          this.prisma.task_assign.findMany({
            where: {
              user_id: { in: pendingUsers },
              status: { in: CONFIRMED_ASSIGNMENT_STATUSES },
              slot: { status: { not: task_slot_status.cancelled } },
            },
            select: {
              user_id: true,
              slot: { select: { id: true, start: true, end: true } },
            },
          }),
          this.prisma.assignment_reconfirmation.findMany({
            where: {
              user_id: { in: pendingUsers },
              status: reconfirmation_status.pending,
            },
            select: {
              user_id: true,
              application_id: true,
              previous_start: true,
              previous_end: true,
              proposed_start: true,
              proposed_end: true,
            },
          }),
        ])
      : [[], []];

    const now = Date.now();
    const overlaps = (
      a: { start: Date; end: Date },
      s: { start: Date; end: Date },
    ) => a.start < s.end && a.end > s.start;
    const positions = new Map<number, number>();
    const waitlisted = rows
      .filter((r) => r.state === user_apply_task_state.waitlisted)
      .sort(
        (a, b) =>
          (a.waitlisted_at?.getTime() ?? 0) -
            (b.waitlisted_at?.getTime() ?? 0) || a.id - b.id,
      );
    const perSlot = new Map<number, number>();
    for (const r of waitlisted) {
      const n = (perSlot.get(r.slot_id!) ?? 0) + 1;
      perSlot.set(r.slot_id!, n);
      positions.set(r.id, n);
    }

    const applications = rows.map((r) => {
      const slot = slotById.get(r.slot_id!)!;
      const blockers: { code: string; message: string }[] = [];
      if (r.state === user_apply_task_state.in_progress) {
        if (!LISTED_EVENT_STATUSES.includes(event.status))
          blockers.push({
            code: 'EVENT_NOT_OPEN',
            message: 'Événement non publié ou terminé.',
          });
        if (slot.status === task_slot_status.cancelled)
          blockers.push({ code: 'SLOT_CANCELLED', message: 'Créneau annulé.' });
        else if (slot.start.getTime() <= now)
          blockers.push({
            code: 'SLOT_STARTED',
            message: 'Créneau déjà commencé.',
          });
        if (slot.free === 0)
          blockers.push({
            code: 'SLOT_FULL',
            message:
              slot.offered > 0
                ? 'Créneau complet (places réservées par des propositions en cours).'
                : 'Créneau complet.',
          });
        if (!r.user.email_verified_at || r.user.deleted_at)
          blockers.push({
            code: 'EMAIL_NOT_VERIFIED',
            message: 'Adresse e-mail du bénévole non vérifiée.',
          });
        if (r.reconfirmations.length > 0)
          blockers.push({
            code: 'RECONFIRMATION_PENDING',
            message:
              'Le bénévole doit d’abord confirmer le nouvel horaire du créneau.',
          });
        else if (
          pendingReconf.some(
            (c) =>
              c.user_id === r.user.id &&
              c.application_id !== r.id &&
              (overlaps(
                { start: c.proposed_start, end: c.proposed_end },
                slot,
              ) ||
                overlaps(
                  { start: c.previous_start, end: c.previous_end },
                  slot,
                )),
          )
        )
          blockers.push({
            code: 'RECONFIRMATION_CONFLICT',
            message:
              'Un changement d’horaire en attente de réponse du bénévole chevauche ce créneau.',
          });
        if (
          busy.some(
            (b) =>
              b.user_id === r.user.id &&
              b.slot &&
              b.slot.id !== slot.id &&
              overlaps(b.slot, slot),
          )
        )
          blockers.push({
            code: 'SCHEDULE_OVERLAP',
            message:
              'Le bénévole a déjà une mission confirmée sur un horaire qui chevauche.',
          });
      }
      return {
        id: r.id,
        slotId: r.slot_id!,
        state: r.state,
        message: r.message,
        createdAt: r.created_at,
        waitlistedAt: r.waitlisted_at,
        waitlistPosition: positions.get(r.id) ?? null,
        decidedAt: r.decided_at,
        decidedBy: r.decided_by ? displayName(r.decided_by) : null,
        decisionNote: r.decision_note,
        withdrawnAt: r.withdrawn_at,
        volunteer: {
          id: r.user.id,
          name: displayName(r.user),
          emailVerified: !!r.user.email_verified_at && !r.user.deleted_at,
          skills: r.user.user_skill.map((s) => s.skill_name),
        },
        offers: r.offers,
        blockers,
      };
    });

    // Lot 6a : score de karma (nombre seul) des candidats, vue déjà réservée à l'équipe
    const scores = await this.karma.scoresOf(rows.map((r) => r.user));
    // Lot 6c : réputation (avis publiés seulement), une requête groupée pour toute la liste
    const reputations = await ReviewService.summaries(
      this.prisma,
      'volunteer_review',
      rows.map((r) => r.user.id),
    );
    // Lot 6d.3 : participations validées et badges utiles (participation, catégorie de la
    // mission), deux requêtes groupées ; information seule : aucun tri ni refus automatique
    const categoriesOf = new Map(
      slots.map((s) => [
        s.id,
        s.task.task_skill_category.map((c) => c.skill_CATEGORY_NAME),
      ]),
    );
    const highlights = await volunteerHighlights(
      this.prisma,
      rows.map((r) => r.user.id),
      [...categoriesOf.values()].flat(),
    );
    return {
      event,
      slots: slotViews,
      /** Bornes du karma (lot 6e) : affichage « n / max » sans constante côté front */
      karmaScale: {
        initial: KARMA_SCALE.initial,
        min: KARMA_SCALE.min,
        max: KARMA_SCALE.max,
      },
      applications: applications.map((a) => ({
        ...a,
        volunteer: {
          ...a.volunteer,
          karma: scores.get(a.volunteer.id) ?? null,
          reviews: reputations.get(a.volunteer.id) ?? null,
          experience: relevantExperience(
            highlights.get(a.volunteer.id),
            categoriesOf.get(a.slotId) ?? [],
          ),
        },
      })),
    };
  }

  /** Désistements des créneaux d'un événement (équipe) : motifs, justificatif (métadonnées), décision. */
  async eventWithdrawals(eventId: number, user: AuthUser) {
    await this.resourceAccess.assertCanManageEvent(
      eventId,
      user,
      'applications',
    );
    const rows = await this.prisma.assignment_withdrawal.findMany({
      where: { slot: { task: { event_id: eventId } } },
      orderBy: [{ withdrawn_at: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        withdrawn_at: true,
        hours_before: true,
        late: true,
        reason: true,
        status: true,
        reviewed_at: true,
        review_note: true,
        penalty_applicable: true,
        slot: {
          select: {
            id: true,
            start: true,
            end: true,
            task: { select: { id: true, name: true } },
          },
        },
        user: {
          select: {
            id: true,
            deleted_at: true,
            profil: { select: { first_name: true, last_name: true }, take: 1 },
          },
        },
        reviewed_by: {
          select: {
            id: true,
            deleted_at: true,
            profil: { select: { first_name: true, last_name: true }, take: 1 },
          },
        },
        attachment: {
          select: {
            scan_status: true,
            file_name: true,
            mime_type: true,
            size: true,
            created_at: true,
            purge_after: true,
            purged_at: true,
          },
        },
        karma_events: {
          where: { kind: karma_event_kind.late_withdrawal },
          select: { status: true },
          take: 1,
        },
      },
    });
    return rows.map((r) => ({
      id: r.id,
      withdrawnAt: r.withdrawn_at,
      hoursBefore: r.hours_before,
      late: r.late,
      reason: r.reason,
      status: r.status,
      reviewedAt: r.reviewed_at,
      reviewedBy: r.reviewed_by ? displayName(r.reviewed_by) : null,
      reviewNote: r.review_note,
      penaltyApplicable: r.penalty_applicable,
      karmaStatus: r.karma_events[0]?.status ?? null,
      slot: r.slot,
      volunteer: { id: r.user.id, name: displayName(r.user) },
      attachment: r.attachment,
    }));
  }

  /** Contrôles d'acceptation propres au bénévole (sous verrous, dans la transaction). */
  private async assertAcceptable(
    tx: Tx,
    applicationId: number,
    volunteerId: number,
    slotId: number,
    volunteer: { email_verified_at: Date | null; deleted_at: Date | null },
  ) {
    if (!volunteer.email_verified_at || volunteer.deleted_at)
      throw conflict(
        'L’adresse e-mail de ce bénévole n’est pas vérifiée : acceptation impossible.',
        'EMAIL_NOT_VERIFIED',
      );
    const slot = await this.loadSlot(slotId, tx);
    this.assertSlotActive(slot);
    await assertNotExcluded(tx, slot.task.event.id, volunteerId);
    const existing = await tx.task_assign.findFirst({
      where: {
        slot_id: slotId,
        user_id: volunteerId,
        status: { not: assignment_status.cancelled },
      },
      select: { id: true },
    });
    if (existing)
      throw conflict(
        'Ce bénévole est déjà affecté à ce créneau.',
        'ALREADY_ASSIGNED',
      );
    const reconfirmations = await tx.assignment_reconfirmation.findMany({
      where: { user_id: volunteerId, status: reconfirmation_status.pending },
      select: {
        application_id: true,
        previous_start: true,
        previous_end: true,
        proposed_start: true,
        proposed_end: true,
      },
    });
    if (reconfirmations.some((r) => r.application_id === applicationId))
      throw conflict(
        'Le bénévole doit d’abord confirmer le nouvel horaire de ce créneau.',
        'RECONFIRMATION_PENDING',
      );
    const hits = (start: Date, end: Date) =>
      start < slot.end && end > slot.start;
    if (
      reconfirmations.some(
        (r) =>
          hits(r.proposed_start, r.proposed_end) ||
          hits(r.previous_start, r.previous_end),
      )
    )
      throw conflict(
        'Un changement d’horaire en attente de réponse du bénévole chevauche ce créneau.',
        'RECONFIRMATION_CONFLICT',
      );
    await this.assertNoOverlap(tx, volunteerId, slot, true);
  }

  // ---------------------------------------------------------------------------------------------
  // Tâches périodiques (EventLifecycleService)
  // ---------------------------------------------------------------------------------------------

  /** Propositions sans réponse à l'échéance : expirées, la place est de nouveau libre. */
  async expireOffers(now = new Date()): Promise<number> {
    const { count } = await this.prisma.waitlist_offer.updateMany({
      where: {
        status: waitlist_offer_status.pending,
        expires_at: { lte: now },
      },
      data: { status: waitlist_offer_status.expired },
    });
    if (count > 0)
      this.logger.log(`${count} proposition(s) de place expirée(s)`);
    return count;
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
  // Vue du bénévole
  // ---------------------------------------------------------------------------------------------

  /** Candidatures, propositions et missions du bénévole connecté (optionnellement par événement). */
  async mine(user: AuthUser, eventId?: number) {
    const slotFilter = eventId ? { slot: { task: { event_id: eventId } } } : {};
    const slotSelect = {
      select: {
        id: true,
        start: true,
        end: true,
        status: true,
        task: {
          select: {
            id: true,
            name: true,
            event: {
              select: { id: true, name: true, status: true, timezone: true },
            },
          },
        },
      },
    } as const;
    const [applications, assignments] = await Promise.all([
      this.prisma.user_apply_task.findMany({
        where: { user_id: user.userId, slot_id: { not: null }, ...slotFilter },
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        take: 100,
        select: {
          id: true,
          state: true,
          message: true,
          created_at: true,
          waitlisted_at: true,
          decided_at: true,
          decision_note: true,
          withdrawn_at: true,
          slot_id: true,
          slot: slotSelect,
          offers: {
            orderBy: { id: 'desc' },
            take: 1,
            select: {
              id: true,
              status: true,
              offered_at: true,
              expires_at: true,
              responded_at: true,
            },
          },
        },
      }),
      this.prisma.task_assign.findMany({
        where: { user_id: user.userId, slot_id: { not: null }, ...slotFilter },
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        take: 100,
        select: {
          id: true,
          status: true,
          created_at: true,
          cancelled_at: true,
          cancel_reason: true,
          slot: slotSelect,
          withdrawal: {
            select: {
              id: true,
              late: true,
              hours_before: true,
              status: true,
              reason: true,
              review_note: true,
              withdrawn_at: true,
              attachment: {
                select: { file_name: true, size: true, purged_at: true },
              },
            },
          },
          reconfirmations: {
            where: { status: reconfirmation_status.pending },
            select: { id: true },
            take: 1,
          },
        },
      }),
    ]);

    // Position en liste d'attente (ordre explicite : waitlisted_at, id)
    const positions = new Map<number, number>();
    for (const a of applications.filter(
      (x) => x.state === user_apply_task_state.waitlisted,
    )) {
      positions.set(
        a.id,
        (await this.prisma.user_apply_task.count({
          where: {
            slot_id: a.slot_id,
            state: user_apply_task_state.waitlisted,
            OR: [
              { waitlisted_at: { lt: a.waitlisted_at! } },
              { waitlisted_at: a.waitlisted_at!, id: { lt: a.id } },
            ],
          },
        })) + 1,
      );
    }

    return {
      applications: applications.map(({ offers, slot, ...a }) => ({
        ...a,
        slot: this.presentSlot(slot!),
        waitlistPosition: positions.get(a.id) ?? null,
        offer: offers[0] ?? null,
      })),
      assignments: assignments.map(({ reconfirmations, slot, ...a }) => ({
        ...a,
        slot: this.presentSlot(slot!),
        pendingReconfirmationId: reconfirmations[0]?.id ?? null,
      })),
    };
  }

  // ---------------------------------------------------------------------------------------------
  // Outils internes
  // ---------------------------------------------------------------------------------------------

  private presentSlot(slot: {
    id: number;
    start: Date;
    end: Date;
    status: task_slot_status;
    task: {
      id: number;
      name: string;
      event: {
        id: number;
        name: string | null;
        status: event_status;
        timezone: string;
      };
    };
  }) {
    return {
      id: slot.id,
      start: slot.start,
      end: slot.end,
      status: slot.status,
      task: { id: slot.task.id, name: slot.task.name },
      event: slot.task.event,
    };
  }

  private async loadSlot(slotId: number, db: Tx | PrismaService = this.prisma) {
    const slot = await db.task_slot.findUnique({
      where: { id: slotId },
      select: SLOT_CONTEXT,
    });
    if (!slot) throw new NotFoundException('Créneau introuvable');
    return slot;
  }

  private assertSlotActive(
    slot: Prisma.task_slotGetPayload<{ select: typeof SLOT_CONTEXT }>,
  ) {
    const { event } = slot.task;
    if (
      !LISTED_EVENT_STATUSES.includes(event.status) ||
      (event.organization &&
        event.organization.status !== organization_status.active)
    )
      throw conflict(
        'Cet événement n’accepte pas de candidatures.',
        'EVENT_NOT_OPEN',
      );
    if (slot.status === task_slot_status.cancelled)
      throw conflict('Ce créneau est annulé.', 'SLOT_CANCELLED');
    if (slot.start.getTime() <= Date.now())
      throw conflict('Ce créneau a déjà commencé.', 'SLOT_STARTED');
  }

  /** Candidature : événement ouvert, créneau ouvert (non fermé) et à venir (BL-CAND-01). */
  private assertOpenForApplications(
    slot: Prisma.task_slotGetPayload<{ select: typeof SLOT_CONTEXT }>,
  ) {
    this.assertSlotActive(slot);
    if (slot.status === task_slot_status.closed)
      throw conflict(
        'Les inscriptions sont fermées sur ce créneau.',
        'SLOT_CLOSED',
      );
  }

  /** Ordre lot 3 : tâche (partagé) → créneau (partagé ou exclusif). */
  private async lockSlot(
    tx: Tx,
    taskId: number,
    slotId: number,
    mode: 'share' | 'update',
  ) {
    await tx.$queryRaw`SELECT id FROM task WHERE id = ${taskId} LOCK IN SHARE MODE`;
    if (mode === 'update')
      await tx.$queryRaw`SELECT id FROM task_slot WHERE id = ${slotId} FOR UPDATE`;
    else
      await tx.$queryRaw`SELECT id FROM task_slot WHERE id = ${slotId} LOCK IN SHARE MODE`;
  }

  private async lockUser(tx: Tx, userId: number) {
    await tx.$queryRaw`SELECT id FROM \`user\` WHERE id = ${userId} FOR UPDATE`;
  }

  private async seats(
    db: Tx | PrismaService,
    slotId: number,
    capacity: number,
  ) {
    const [held, offered] = await Promise.all([
      db.task_assign.count({ where: { slot_id: slotId, ...SEAT_HOLDING } }),
      db.waitlist_offer.count({
        where: { slot_id: slotId, status: waitlist_offer_status.pending },
      }),
    ]);
    return { held, offered, free: freeSeats(capacity, held, offered) };
  }

  private async assertNoDuplicate(tx: Tx, slotId: number, userId: number) {
    const [application, assignment] = await Promise.all([
      tx.user_apply_task.findFirst({
        where: {
          slot_id: slotId,
          user_id: userId,
          state: { in: LIVE_APPLICATION_STATES },
        },
        select: { state: true },
      }),
      tx.task_assign.findFirst({
        where: {
          slot_id: slotId,
          user_id: userId,
          status: { not: assignment_status.cancelled },
        },
        select: { id: true },
      }),
    ]);
    if (assignment)
      throw conflict(
        'Vous êtes déjà affecté à ce créneau.',
        'ALREADY_ASSIGNED',
      );
    if (application)
      throw conflict(
        application.state === user_apply_task_state.waitlisted
          ? 'Vous êtes déjà en liste d’attente sur ce créneau.'
          : 'Vous avez déjà une candidature active sur ce créneau.',
        'ALREADY_APPLIED',
      );
  }

  /** Aucune mission confirmée qui chevauche ce créneau (BL-TASK-02, tous événements). */
  private async assertNoOverlap(
    tx: Tx,
    userId: number,
    slot: { id: number; start: Date; end: Date },
    forOrganizer = false,
  ) {
    const other = await tx.task_assign.findFirst({
      where: {
        user_id: userId,
        status: { in: CONFIRMED_ASSIGNMENT_STATUSES },
        slot: {
          id: { not: slot.id },
          status: { not: task_slot_status.cancelled },
          start: { lt: slot.end },
          end: { gt: slot.start },
        },
      },
      select: {
        task: { select: { name: true, event: { select: { name: true } } } },
      },
    });
    if (other)
      throw conflict(
        `Ce créneau chevauche ${forOrganizer ? 'une mission confirmée du bénévole' : 'votre mission'} « ${other.task.name} » (${other.task.event.name ?? 'autre événement'}).`,
        'SCHEDULE_OVERLAP',
      );
  }

  private async offerHead(offerId: number, user: AuthUser) {
    const head = await this.prisma.waitlist_offer.findUnique({
      where: { id: offerId },
      select: {
        application_id: true,
        slot_id: true,
        slot: { select: { task_id: true } },
        application: { select: { user_id: true } },
      },
    });
    if (!head || head.application.user_id !== user.userId)
      throw new NotFoundException('Proposition introuvable');
    return head;
  }

  private assertOfferOpen(
    offer: { status: waitlist_offer_status; expires_at: Date },
    now: Date,
  ) {
    if (offer.status !== waitlist_offer_status.pending)
      throw conflict(
        offer.status === waitlist_offer_status.expired
          ? 'Cette proposition a expiré.'
          : 'Cette proposition est close.',
        offer.status === waitlist_offer_status.expired
          ? 'OFFER_EXPIRED'
          : 'OFFER_CLOSED',
        { status: offer.status },
      );
    if (offer.expires_at.getTime() <= now.getTime())
      throw conflict('Cette proposition a expiré.', 'OFFER_EXPIRED');
  }

  private async applicationView(id: number) {
    return this.prisma.user_apply_task.findUniqueOrThrow({
      where: { id },
      select: {
        id: true,
        state: true,
        slot_id: true,
        message: true,
        created_at: true,
        waitlisted_at: true,
        withdrawn_at: true,
      },
    });
  }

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

  private async offerView(id: number) {
    return this.prisma.waitlist_offer.findUniqueOrThrow({
      where: { id },
      select: {
        id: true,
        application_id: true,
        status: true,
        offered_at: true,
        expires_at: true,
        responded_at: true,
      },
    });
  }
}
