import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';
import {
  event_status,
  karma_event_kind,
  reconfirmation_status,
  task_slot_status,
  user_apply_task_state,
  waitlist_offer_status,
} from 'prisma/generated/prisma/enums';
import {
  CONFIRMED_ASSIGNMENT_STATUSES,
  SEAT_HOLDING,
} from 'src/task/task-view';
import { freeSeats } from './application-rules';
import { LISTED_EVENT_STATUSES } from 'src/event/event-rules';
import { displayName } from 'src/user/display-name';
import { KarmaService } from 'src/karma/karma.service';
import { KARMA_SCALE } from 'src/karma/karma-rules';
import { reviewSummaries } from 'src/review/review-summaries';
import {
  relevantExperience,
  volunteerHighlights,
} from 'src/badge/badge-presentation';

/**
 * Vues de lecture des candidatures (lots 4a-4b, 6) : gestion d'un événement par l'équipe
 * (capacité, rangs, freins indicatifs, réputation), désistements de l'événement, espace du
 * bénévole. Aucune écriture : toute décision est recontrôlée sous verrou par les services
 * d'écriture.
 */
@Injectable()
export class ApplicationQueryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly resourceAccess: ResourceAccessService,
    private readonly karma: KarmaService,
  ) {}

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
    const reputations = await reviewSummaries(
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
                select: {
                  file_name: true,
                  size: true,
                  purged_at: true,
                  // État d'analyse antivirus affiché au bénévole (jamais le contenu)
                  scan_status: true,
                },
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
}
