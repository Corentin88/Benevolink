import { assertNotExcluded } from 'src/chat/exclusion';
import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';
import { conflict } from 'src/utils/http-errors';
import { readCommitted } from 'src/utils/transactions';
import {
  assignment_status,
  reconfirmation_status,
  user_apply_task_state,
  waitlist_offer_status,
} from 'prisma/generated/prisma/enums';
import {
  describeSlot,
  eventTeam,
  notify,
  slotContext,
} from 'src/notification/notify';
import {
  type Tx,
  assertNoDuplicate,
  assertNoOverlap,
  assertOpenForApplications,
  assertSlotActive,
  isUniqueViolation,
  loadSlot,
  lockSlot,
  lockUser,
  seats as slotSeats,
} from './application-guards';
import { ApplyDto, DecideApplicationDto } from './dto/application.dto';

/**
 * Candidatures des bénévoles et décisions de l'équipe (lots 4a-4b, BL-CAND-01..05).
 * Liste d'attente : WaitlistService ; désistements : WithdrawalService ; vues de lecture :
 * ApplicationQueryService ; verrous et contrôles partagés : application-guards.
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
  constructor(
    private readonly prisma: PrismaService,
    private readonly resourceAccess: ResourceAccessService,
  ) {}

  // ---------------------------------------------------------------------------------------------
  // Candidature
  // ---------------------------------------------------------------------------------------------

  async apply(slotId: number, dto: ApplyDto, user: AuthUser) {
    await this.resourceAccess.assertEmailVerified(user);
    const slot = await loadSlot(slotId, this.prisma);
    assertOpenForApplications(slot);
    const now = new Date();

    try {
      const id = await readCommitted(this.prisma, async (tx) => {
        await lockSlot(tx, slot.task.id, slotId, 'share');
        await lockUser(tx, user.userId);
        // Lot 7h : exclusion sous verrou de la tâche (sérialisée avec l'exclusion)
        await assertNotExcluded(tx, slot.task.event.id, user.userId);
        // C2 : créneau RELU sous verrou (annulation, fermeture des inscriptions, capacité ou
        // horaires modifiés pendant l'attente du verrou) ; la lecture d'avant ne sert qu'au
        // refus rapide sans transaction
        const current = await loadSlot(slotId, tx);
        assertOpenForApplications(current);
        await assertNoDuplicate(tx, slotId, user.userId);
        await assertNoOverlap(tx, user.userId, current);

        const seats = await slotSeats(tx, slotId, current.capacity);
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
      await lockSlot(tx, head.task_id, head.slot_id!, 'share');
      await tx.$queryRaw`SELECT id FROM user_apply_task WHERE id = ${id} FOR UPDATE`;
      await lockUser(tx, user.userId);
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
        await lockSlot(
          tx,
          head.slot!.task_id,
          slotId,
          accept ? 'update' : 'share',
        );
        await tx.$queryRaw`SELECT id FROM user_apply_task WHERE id = ${id} FOR UPDATE`;
        await lockUser(tx, head.user_id);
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
          const slot = await loadSlot(slotId, tx);
          const seats = await slotSeats(tx, slotId, slot.capacity);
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
    const slot = await loadSlot(slotId, tx);
    assertSlotActive(slot);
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
    await assertNoOverlap(tx, volunteerId, slot, true);
  }

  // ---------------------------------------------------------------------------------------------
  // Outils internes
  // ---------------------------------------------------------------------------------------------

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
}
