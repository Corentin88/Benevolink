import { createHash } from 'node:crypto';
import { assertScanned } from 'src/antivirus/scan-access';
import {
  BadRequestException,
  GoneException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import type { Prisma } from 'prisma/generated/prisma/client';
import {
  assignment_status,
  attendance_claim_kind,
  attendance_claim_status,
  attendance_outcome,
  karma_event_kind,
  karma_event_status,
  task_slot_status,
} from 'prisma/generated/prisma/enums';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';
import {
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_RETENTION_AFTER_REVIEW_DAYS,
  ATTACHMENT_RETENTION_DAYS,
  attachmentPurgeDate,
  safeFileName,
  sniffAttachmentType,
} from 'src/application/application-rules';
import type { UploadedJustification } from 'src/application/withdrawal.service';
import { conflict } from 'src/utils/http-errors';
import { displayName } from 'src/user/display-name';
import { readCommitted } from 'src/utils/transactions';
import { KarmaService } from 'src/karma/karma.service';
import { BadgeService } from 'src/badge/badge.service';
import { RewardSyncService } from 'src/reward-sync/reward-sync.service';
import { ReviewService } from 'src/review/review.service';
import {
  describeSlot,
  eventTeam,
  notify,
  slotContext,
} from 'src/notification/notify';
import {
  attendanceTimingError,
  karmaPlan,
  slotPhase,
  type KarmaStatus,
} from './attendance-rules';
import {
  CreateClaimDto,
  RecordAttendanceDto,
  ResolveClaimDto,
} from './dto/attendance.dto';

type Tx = Prisma.TransactionClient;

/** Affectations pointables : toutes sauf les annulées (désistements, créneaux annulés…). */
const TRACKED_STATUSES: assignment_status[] = [
  assignment_status.active,
  assignment_status.change_pending,
  assignment_status.cancellation_requested,
  assignment_status.completed,
  assignment_status.no_show,
];

const PERSON = {
  select: {
    id: true,
    deleted_at: true,
    profil: { select: { first_name: true, last_name: true }, take: 1 },
  },
} as const;

const RECORD_SELECT = {
  id: true,
  outcome: true,
  absence_status: true,
  minutes_worked: true,
  note: true,
  recorded_at: true,
  correction_of_id: true,
  correction_reason: true,
  superseded_at: true,
  recorded_by: PERSON,
} satisfies Prisma.attendance_recordSelect;

const CLAIM_SELECT = {
  id: true,
  record_id: true,
  kind: true,
  message: true,
  status: true,
  created_at: true,
  resolved_at: true,
  resolution_note: true,
  resolved_by: PERSON,
  attachment: {
    select: {
      scan_status: true,
      file_name: true,
      mime_type: true,
      size: true,
      purge_after: true,
      purged_at: true,
    },
  },
} satisfies Prisma.attendance_claimSelect;

type RecordRow = Prisma.attendance_recordGetPayload<{
  select: typeof RECORD_SELECT;
}>;
type ClaimRow = Prisma.attendance_claimGetPayload<{
  select: typeof CLAIM_SELECT;
}>;

const presentRecord = (r: RecordRow) => ({
  id: r.id,
  outcome: r.outcome,
  absenceStatus: r.absence_status,
  minutesWorked: r.minutes_worked,
  note: r.note,
  recordedAt: r.recorded_at,
  recordedBy: r.recorded_by ? displayName(r.recorded_by) : null,
  correctionOfId: r.correction_of_id,
  correctionReason: r.correction_reason,
  supersededAt: r.superseded_at,
});

const presentClaim = (c: ClaimRow) => ({
  id: c.id,
  recordId: c.record_id,
  kind: c.kind,
  message: c.message,
  status: c.status,
  createdAt: c.created_at,
  resolvedAt: c.resolved_at,
  resolvedBy: c.resolved_by ? displayName(c.resolved_by) : null,
  resolutionNote: c.resolution_note,
  attachment: c.attachment,
});

/**
 * Suivi des participations (lot 4c, BL-MISSION-*) : l'équipe de l'association (ou un admin)
 * pointe chaque affectation — présence, départ anticipé, absence à examiner / justifiée /
 * injustifiée — jamais le bénévole lui-même. Registre en ajout seul : une correction remplace
 * le pointage précédent (auteur, date, motif conservés) ; verrou optimiste `expectedRecordId`.
 * Une affectation n'est jamais réputée effectuée sans pointage (anciennes missions comprises).
 *
 * Karma : un événement au plus par nature et par affectation (index unique), mis à jour à
 * chaque correction ; aucun point attribué.
 *
 * Verrous (ordre du lot 3) : tâche (partagé) → créneau (partagé) → affectation (exclusif).
 */
@Injectable()
export class AttendanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly resourceAccess: ResourceAccessService,
    private readonly karma: KarmaService,
    private readonly badges: BadgeService,
    private readonly reviews: ReviewService,
    private readonly rewards: RewardSyncService,
  ) {}

  // ---------------------------------------------------------------------------------------------
  // Équipe de l'association
  // ---------------------------------------------------------------------------------------------

  /** Vue de suivi d'un événement : créneaux, bénévoles affectés, pointages, demandes. */
  async eventAttendance(eventId: number, user: AuthUser) {
    await this.resourceAccess.assertCanManageEvent(eventId, user, 'attendance');
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: { id: true, name: true, status: true, timezone: true },
    });
    if (!event) throw new NotFoundException('Événement introuvable');
    const slots = await this.prisma.task_slot.findMany({
      where: { task: { event_id: eventId } },
      orderBy: [{ start: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        start: true,
        end: true,
        capacity: true,
        status: true,
        task: { select: { id: true, name: true } },
        task_assign: {
          where: { status: { in: TRACKED_STATUSES } },
          orderBy: { id: 'asc' },
          select: {
            id: true,
            status: true,
            created_at: true,
            user: PERSON,
            attendance: {
              orderBy: [{ recorded_at: 'desc' }, { id: 'desc' }],
              select: {
                ...RECORD_SELECT,
                claims: {
                  orderBy: { id: 'desc' },
                  select: CLAIM_SELECT,
                },
              },
            },
            karma_events: {
              select: { kind: true, status: true },
            },
          },
        },
      },
    });
    const now = new Date();
    const view = slots.map((s) => ({
      id: s.id,
      start: s.start,
      end: s.end,
      capacity: s.capacity,
      status: s.status,
      phase: slotPhase(s, now),
      task: s.task,
      assignments: s.task_assign.map((a) => this.presentAssignment(a)),
    }));
    const all = view.flatMap((s) =>
      s.status === task_slot_status.cancelled
        ? []
        : s.assignments.map((a) => ({ a, phase: s.phase })),
    );
    const totals = {
      present: all.filter((x) => x.a.current?.outcome === 'present').length,
      partial: all.filter((x) => x.a.current?.outcome === 'partial').length,
      absent: all.filter((x) => x.a.current?.outcome === 'absent').length,
      toRecord: all.filter((x) => !x.a.current && x.phase !== 'upcoming')
        .length,
      openClaims: all.filter((x) => x.a.openClaim).length,
    };
    // Lot 6a : score de karma (nombre seul) des bénévoles suivis, vue réservée à l'équipe
    const scores = await this.karma.scoresOf(
      slots.flatMap((s) => s.task_assign.map((a) => a.user)),
    );
    return {
      event,
      slots: view.map((s) => ({
        ...s,
        assignments: s.assignments.map((a) => ({
          ...a,
          volunteer: {
            ...a.volunteer,
            karma: scores.get(a.volunteer.id) ?? null,
          },
        })),
      })),
      totals,
    };
  }

  /**
   * Pointage (ou correction) d'une affectation par l'équipe. Refusé : bénévole lui-même,
   * affectation annulée, créneau annulé, présence avant la fin, absence avant le début,
   * pointage modifié entre-temps (`STALE_ATTENDANCE`), correction sans motif.
   */
  async record(assignmentId: number, dto: RecordAttendanceDto, user: AuthUser) {
    const head = await this.assignmentHead(assignmentId);
    await this.resourceAccess.assertCanManageEvent(
      head.task.event_id,
      user,
      'attendance',
    );
    if (head.user_id === user.userId)
      throw conflict(
        'Vous ne pouvez pas pointer votre propre participation.',
        'SELF_ATTENDANCE',
      );
    const now = new Date();
    const recordId = await readCommitted(this.prisma, async (tx) => {
      await this.lockAssignment(tx, head.task_id, head.slot_id, assignmentId);
      // Lot 6a : verrou du compte avant les écritures qui le référencent (karma_event)
      await this.karma.lockVolunteer(tx, head.user_id);
      const a = await tx.task_assign.findUniqueOrThrow({
        where: { id: assignmentId },
        select: {
          status: true,
          slot: { select: { start: true, end: true, status: true } },
          attendance: {
            where: { superseded_at: null },
            select: { id: true, outcome: true, absence_status: true },
          },
          karma_events: {
            where: { kind: karma_event_kind.late_replacement },
            select: { id: true },
          },
        },
      });
      if (a.status === assignment_status.cancelled)
        throw conflict(
          'Cette affectation est annulée : aucun pointage possible.',
          'ASSIGNMENT_CANCELLED',
        );
      if (!a.slot || a.slot.status === task_slot_status.cancelled)
        throw conflict(
          'Ce créneau est annulé : aucun pointage possible.',
          'SLOT_CANCELLED',
        );
      const current = a.attendance[0] ?? null;
      if ((current?.id ?? null) !== (dto.expectedRecordId ?? null))
        throw conflict(
          'Ce pointage vient d’être modifié par un autre membre de l’équipe : rechargez la page.',
          'STALE_ATTENDANCE',
        );
      // Statuer sur une absence « à examiner » n'est pas une correction ; tout le reste l'est
      const decidingAbsence =
        current?.outcome === attendance_outcome.absent &&
        current.absence_status === 'pending' &&
        dto.outcome === 'absent';
      if (current && !decidingAbsence && !dto.correctionReason)
        throw new BadRequestException(
          'Indiquez le motif de la correction du pointage.',
        );
      const timing = attendanceTimingError(
        dto.outcome,
        a.slot,
        now,
        dto.minutesWorked,
      );
      if (timing) throw conflict(timing.message, timing.code);
      // Remplaçant tardif parti avant la fin : le bonus se décide explicitement
      const hasBonus = a.karma_events.length > 0;
      if (
        hasBonus &&
        dto.outcome === attendance_outcome.partial &&
        dto.replacementBonus === undefined
      )
        throw new BadRequestException({
          message:
            'Remplacement de dernière minute : indiquez si le départ anticipé est justifié (bonus retenu) ou non (aucun bonus).',
          code: 'BONUS_DECISION_REQUIRED',
        });

      const absence =
        dto.outcome === 'absent' ? (dto.absenceStatus ?? 'pending') : null;
      if (current)
        await tx.attendance_record.update({
          where: { id: current.id },
          data: { superseded_at: now, active_assignment_id: null },
        });
      const created = await tx.attendance_record.create({
        data: {
          assignment_id: assignmentId,
          outcome: dto.outcome,
          absence_status: absence,
          minutes_worked: dto.outcome === 'partial' ? dto.minutesWorked : null,
          note: dto.note || null,
          recorded_by_id: user.userId,
          recorded_at: now,
          correction_of_id: current?.id ?? null,
          correction_reason: current ? dto.correctionReason || null : null,
          active_assignment_id: assignmentId,
        },
        select: { id: true },
      });
      await tx.task_assign.update({
        where: { id: assignmentId },
        data: {
          status:
            dto.outcome === attendance_outcome.absent
              ? assignment_status.no_show
              : assignment_status.completed,
        },
      });
      await this.syncKarma(tx, {
        assignmentId,
        userId: head.user_id,
        slotId: head.slot_id,
        recordId: created.id,
        plan: karmaPlan(
          dto.outcome,
          absence,
          dto.outcome === attendance_outcome.partial
            ? (dto.replacementBonus ?? null)
            : null,
        ),
        deciderId: user.userId,
        now,
      });
      // Lot 6a : karma du bénévole aligné dans la même transaction (verrou compte en dernier)
      await this.karma.reconcileVolunteer(tx, head.user_id, head.task.event_id);
      // Lot 6b : badges du bénévole réévalués dans la même transaction (correction comprise)
      await this.badges.reconcileVolunteerEvent(
        tx,
        head.user_id,
        head.task.event_id,
        { now },
      );
      // Lot 6c : fenêtre d'évaluation (ouverture tardive, invalidation, rétablissement)
      await this.reviews.syncWindow(tx, head.user_id, head.task.event_id, now);
      // Karma associatif : demande persistante, validée avec le pointage (traitée après)
      await this.karma.requestOrganizationSync(tx, head.task.event_id, now);
      return created.id;
    });
    // Récompense associative : réévaluée après validation (correction comprise)
    await this.rewards.afterParticipationChange(head.task.event_id);
    return this.prisma.attendance_record
      .findUniqueOrThrow({ where: { id: recordId }, select: RECORD_SELECT })
      .then(presentRecord);
  }

  /** Traitement d'une demande du bénévole (acceptée / rejetée) ; corriger reste un pointage. */
  async resolveClaim(claimId: number, dto: ResolveClaimDto, user: AuthUser) {
    const claim = await this.prisma.attendance_claim.findUnique({
      where: { id: claimId },
      select: {
        user_id: true,
        record: {
          select: {
            assignment_id: true,
            assignment: {
              select: {
                slot_id: true,
                task_id: true,
                task: { select: { event_id: true } },
              },
            },
          },
        },
      },
    });
    if (!claim) throw new NotFoundException('Demande introuvable');
    const a = claim.record.assignment;
    await this.resourceAccess.assertCanManageEvent(
      a.task.event_id,
      user,
      'attendance',
    );
    if (claim.user_id === user.userId)
      throw conflict(
        'Vous ne pouvez pas traiter votre propre demande.',
        'SELF_REVIEW',
      );
    const now = new Date();
    await readCommitted(this.prisma, async (tx) => {
      await this.lockAssignment(
        tx,
        a.task_id,
        a.slot_id!,
        claim.record.assignment_id,
      );
      const { count } = await tx.attendance_claim.updateMany({
        where: { id: claimId, status: attendance_claim_status.open },
        data: {
          status: dto.accepted
            ? attendance_claim_status.accepted
            : attendance_claim_status.rejected,
          resolved_by_id: user.userId,
          resolved_at: now,
          resolution_note: dto.note || null,
        },
      });
      if (count === 0)
        throw conflict('Cette demande a déjà été traitée.', 'CLAIM_NOT_OPEN');
      const ctx = await slotContext(tx, a.slot_id!);
      if (ctx)
        await notify(
          tx,
          [
            {
              userId: claim.user_id,
              kind: 'attendance_claim_resolved',
              title: dto.accepted
                ? 'Demande de présence acceptée'
                : 'Demande de présence rejetée',
              body: `L’équipe a traité votre demande : ${describeSlot(ctx)}.${dto.accepted ? ' Le pointage peut avoir été corrigé.' : ''}`,
              link: '/mes-candidatures',
              resourceType: 'attendance_claim',
              resourceId: claimId,
              eventId: ctx.eventId,
              dedupeKey: `claim:${claimId}:resolved`,
            },
          ],
          user.userId,
        );
      const purge = attachmentPurgeDate(
        now,
        ATTACHMENT_RETENTION_AFTER_REVIEW_DAYS,
      );
      await tx.withdrawal_attachment.updateMany({
        where: { claim_id: claimId, purge_after: { gt: purge } },
        data: { purge_after: purge },
      });
    });
    return this.claimView(claimId);
  }

  // ---------------------------------------------------------------------------------------------
  // Bénévole
  // ---------------------------------------------------------------------------------------------

  /** Résultats de participation du bénévole connecté (pointages en vigueur et demandes). */
  async mine(user: AuthUser) {
    const rows = await this.prisma.attendance_record.findMany({
      where: {
        superseded_at: null,
        assignment: { user_id: user.userId },
      },
      select: {
        ...RECORD_SELECT,
        assignment_id: true,
        claims: { orderBy: { id: 'desc' }, select: CLAIM_SELECT },
      },
    });
    return rows.map((r) => ({
      assignmentId: r.assignment_id,
      current: presentRecord(r),
      claims: r.claims.map(presentClaim),
    }));
  }

  /**
   * Demande du bénévole sur son pointage en vigueur : justification d'une absence ou demande
   * de correction. Une seule demande ouverte à la fois. Jamais une validation de présence.
   */
  async createClaim(assignmentId: number, dto: CreateClaimDto, user: AuthUser) {
    const head = await this.assignmentHead(assignmentId);
    if (head.user_id !== user.userId)
      throw new NotFoundException('Mission introuvable');
    if (!dto.message)
      throw new BadRequestException(
        'Expliquez votre demande en quelques mots.',
      );
    const claimId = await readCommitted(this.prisma, async (tx) => {
      await this.lockAssignment(tx, head.task_id, head.slot_id, assignmentId);
      const current = await tx.attendance_record.findFirst({
        where: { assignment_id: assignmentId, superseded_at: null },
        select: {
          id: true,
          outcome: true,
          claims: {
            where: { status: attendance_claim_status.open },
            select: { id: true },
          },
        },
      });
      if (!current)
        throw conflict(
          'Votre participation n’a pas encore été pointée.',
          'NOT_RECORDED',
        );
      if (
        dto.kind === attendance_claim_kind.justification &&
        current.outcome !== attendance_outcome.absent
      )
        throw conflict(
          'Une justification ne concerne qu’une absence.',
          'NOT_ABSENT',
        );
      if (current.claims.length > 0)
        throw conflict(
          'Une demande est déjà en cours d’examen pour cette mission.',
          'CLAIM_ALREADY_OPEN',
        );
      const created = await tx.attendance_claim.create({
        data: {
          record_id: current.id,
          user_id: user.userId,
          kind: dto.kind,
          message: dto.message,
        },
        select: { id: true },
      });
      const ctx = await slotContext(tx, head.slot_id);
      if (ctx)
        await notify(
          tx,
          (await eventTeam(tx, ctx.eventId, { delegates: true })).map(
            (userId) => ({
              userId,
              kind: 'attendance_claim_received' as const,
              title:
                dto.kind === attendance_claim_kind.justification
                  ? 'Justification d’absence à examiner'
                  : 'Demande de correction de pointage',
              body: `Un bénévole conteste ou justifie son pointage : ${describeSlot(ctx)}.`,
              link: `/event/${ctx.eventId}/presences`,
              resourceType: 'attendance_claim',
              resourceId: created.id,
              eventId: ctx.eventId,
              dedupeKey: `claim:${created.id}:received`,
            }),
          ),
          user.userId,
        );
      return created.id;
    });
    return this.claimView(claimId);
  }

  /** Justificatif d'une demande ouverte (mêmes règles que le lot 4a : type vérifié, privé, purgé). */
  async addClaimAttachment(
    claimId: number,
    file: UploadedJustification | undefined,
    user: AuthUser,
  ) {
    const claim = await this.prisma.attendance_claim.findUnique({
      where: { id: claimId },
      select: { user_id: true, status: true },
    });
    if (!claim || claim.user_id !== user.userId)
      throw new NotFoundException('Demande introuvable');
    if (claim.status !== attendance_claim_status.open)
      throw conflict('Cette demande a déjà été traitée.', 'CLAIM_NOT_OPEN');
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
      where: { claim_id: claimId },
      create: { claim_id: claimId, ...data },
      update: data,
    });
    return this.claimView(claimId);
  }

  /** Lecture du justificatif : l'auteur de la demande ou l'équipe de l'événement. */
  async getClaimAttachment(claimId: number, user: AuthUser) {
    const claim = await this.prisma.attendance_claim.findUnique({
      where: { id: claimId },
      select: {
        user_id: true,
        record: {
          select: {
            assignment: { select: { task: { select: { event_id: true } } } },
          },
        },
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
    if (!claim) throw new NotFoundException('Justificatif introuvable');
    if (claim.user_id !== user.userId)
      await this.resourceAccess.assertCanManageEvent(
        claim.record.assignment.task.event_id,
        user,
        'attendance',
      );
    if (!claim.attachment)
      throw new NotFoundException('Justificatif introuvable');
    if (claim.attachment.purged_at || !claim.attachment.data)
      throw new GoneException(
        'Ce justificatif a été supprimé (durée de conservation écoulée).',
      );
    assertScanned(claim.attachment.scan_status);
    return {
      fileName: claim.attachment.file_name,
      mimeType: claim.attachment.mime_type,
      data: Buffer.from(claim.attachment.data),
    };
  }

  // ---------------------------------------------------------------------------------------------
  // Outils internes
  // ---------------------------------------------------------------------------------------------

  private async assignmentHead(id: number) {
    const head = await this.prisma.task_assign.findUnique({
      where: { id },
      select: {
        user_id: true,
        task_id: true,
        slot_id: true,
        task: { select: { event_id: true } },
      },
    });
    if (!head?.slot_id) throw new NotFoundException('Mission introuvable');
    return { ...head, slot_id: head.slot_id };
  }

  private async lockAssignment(
    tx: Tx,
    taskId: number,
    slotId: number,
    assignmentId: number,
  ) {
    await tx.$queryRaw`SELECT id FROM task WHERE id = ${taskId} LOCK IN SHARE MODE`;
    await tx.$queryRaw`SELECT id FROM task_slot WHERE id = ${slotId} LOCK IN SHARE MODE`;
    await tx.$queryRaw`SELECT id FROM task_assign WHERE id = ${assignmentId} FOR UPDATE`;
  }

  /** Un événement par nature et par affectation : créé, mis à jour ou écarté, jamais dupliqué. */
  private async syncKarma(
    tx: Tx,
    p: {
      assignmentId: number;
      userId: number;
      slotId: number;
      recordId: number;
      plan: ReturnType<typeof karmaPlan>;
      deciderId: number;
      now: Date;
    },
  ) {
    const existing = await tx.karma_event.findMany({
      where: { assignment_id: p.assignmentId },
      select: { id: true, kind: true, status: true, attendance_id: true },
    });
    const apply = async (
      kind: karma_event_kind,
      status: KarmaStatus | null,
      createIfMissing: boolean,
      note: string,
    ) => {
      const row = existing.find((e) => e.kind === kind);
      const target = status ?? karma_event_status.dismissed;
      if (row) {
        // Correction : même ligne mise à jour (jamais de doublon), reliée au pointage en vigueur
        if (row.status !== target)
          await tx.karma_event.update({
            where: { id: row.id },
            data: {
              status: target,
              attendance_id: p.recordId,
              decided_by_id: p.deciderId,
              decided_at: p.now,
              ...(kind === karma_event_kind.late_replacement ? { note } : {}),
            },
          });
        else if (row.attendance_id !== p.recordId)
          await tx.karma_event.update({
            where: { id: row.id },
            data: {
              attendance_id: p.recordId,
              ...(kind === karma_event_kind.late_replacement ? { note } : {}),
            },
          });
        return;
      }
      if (status === null || !createIfMissing) return;
      await tx.karma_event.create({
        data: {
          user_id: p.userId,
          kind,
          status,
          slot_id: p.slotId,
          assignment_id: p.assignmentId,
          attendance_id: p.recordId,
          note,
          decided_by_id: status === 'pending' ? null : p.deciderId,
          decided_at: status === 'pending' ? null : p.now,
        },
      });
    };
    await apply(
      karma_event_kind.participation,
      p.plan.participation,
      true,
      'Participation confirmée par l’équipe',
    );
    await apply(
      karma_event_kind.no_show,
      p.plan.no_show,
      true,
      'Absence déclarée par l’équipe',
    );
    // Bonus de remplacement : seulement s'il existe déjà (place acceptée à 48 h ou moins)
    await apply(
      karma_event_kind.late_replacement,
      p.plan.late_replacement,
      false,
      p.plan.late_replacement === 'confirmed'
        ? 'Bonus retenu : participation confirmée par l’équipe'
        : 'Bonus écarté : absence, départ non justifié ou bonus refusé',
    );
  }

  private presentAssignment(a: {
    id: number;
    status: assignment_status;
    created_at: Date;
    user: {
      id: number;
      deleted_at: Date | null;
      profil: { first_name: string; last_name: string }[];
    };
    attendance: (RecordRow & { claims: ClaimRow[] })[];
    karma_events: { kind: karma_event_kind; status: karma_event_status }[];
  }) {
    const current = a.attendance.find((r) => !r.superseded_at) ?? null;
    const claims = a.attendance.flatMap((r) => r.claims).map(presentClaim);
    return {
      id: a.id,
      status: a.status,
      assignedAt: a.created_at,
      volunteer: { id: a.user.id, name: displayName(a.user) },
      current: current ? presentRecord(current) : null,
      history: a.attendance.map(presentRecord),
      claims,
      openClaim: claims.find((c) => c.status === 'open') ?? null,
      lateReplacement:
        a.karma_events.find((k) => k.kind === karma_event_kind.late_replacement)
          ?.status ?? null,
      karma: a.karma_events,
    };
  }

  private claimView(id: number) {
    return this.prisma.attendance_claim
      .findUniqueOrThrow({ where: { id }, select: CLAIM_SELECT })
      .then(presentClaim);
  }
}
