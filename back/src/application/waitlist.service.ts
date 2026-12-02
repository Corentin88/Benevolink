import { Injectable, Logger, NotFoundException } from '@nestjs/common';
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
  user_apply_task_state,
  waitlist_offer_status,
} from 'prisma/generated/prisma/enums';
import { describeSlot, notify, slotContext } from 'src/notification/notify';
import {
  assertNoOverlap,
  assertSlotActive,
  isUniqueViolation,
  loadSlot,
  lockSlot,
  lockUser,
  seats as slotSeats,
} from './application-guards';
import { isLateWithdrawal, offerExpiry } from './application-rules';
import { OfferSeatDto } from './dto/application.dto';
import { displayName } from 'src/user/display-name';

/**
 * Liste d'attente et propositions de place (lot 4a) : consultation, proposition par l'équipe,
 * acceptation ou refus par le bénévole, retrait par l'équipe, expiration périodique. Une
 * proposition réserve la place jusqu'à la réponse ; seule l'acceptation crée l'affectation.
 * Verrous : voir application-guards.
 */
@Injectable()
export class WaitlistService {
  private readonly logger = new Logger(WaitlistService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly resourceAccess: ResourceAccessService,
  ) {}

  /** Liste d'attente ordonnée d'un créneau (équipe de l'événement). */
  async waitlist(slotId: number, user: AuthUser) {
    const slot = await loadSlot(slotId, this.prisma);
    await this.resourceAccess.assertCanManageEvent(
      slot.task.event.id,
      user,
      'applications',
    );
    const [seats, rows] = await Promise.all([
      slotSeats(this.prisma, slotId, slot.capacity),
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
    const slot = await loadSlot(slotId, this.prisma);
    await this.resourceAccess.assertCanManageEvent(
      slot.task.event.id,
      user,
      'applications',
    );
    assertSlotActive(slot);
    const now = new Date();
    const offerId = await readCommitted(this.prisma, async (tx) => {
      await lockSlot(tx, slot.task.id, slotId, 'update');
      const seats = await slotSeats(tx, slotId, slot.capacity);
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
        await lockSlot(tx, head.slot.task_id, head.slot_id, 'update');
        await tx.$queryRaw`SELECT id FROM user_apply_task WHERE id = ${head.application_id} FOR UPDATE`;
        await lockUser(tx, user.userId);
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
        const slot = await loadSlot(head.slot_id, tx);
        assertSlotActive(slot);
        await assertNoOverlap(tx, user.userId, slot);
        // La place réservée par cette proposition est comptée dans « offered »
        const seats = await slotSeats(tx, head.slot_id, slot.capacity);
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
      await lockSlot(tx, head.slot.task_id, head.slot_id, 'share');
      await tx.$queryRaw`SELECT id FROM user_apply_task WHERE id = ${head.application_id} FOR UPDATE`;
      await lockUser(tx, user.userId);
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
      await lockSlot(tx, head.slot.task_id, head.slot_id, 'update');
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

  // ---------------------------------------------------------------------------------------------
  // Outils internes
  // ---------------------------------------------------------------------------------------------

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
