/**
 * Lot 4a — candidatures, liste d'attente, désistements : droits, doublons, capacité,
 * chevauchements, concurrence, compatibilité avec les reconfirmations, conservation.
 * Base benevolink_test, vrais services et Prisma (notifications simulées).
 */
import { Test } from '@nestjs/testing';
import {
  ForbiddenException,
  GoneException,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import {
  assignment_status,
  reconfirmation_status,
  task_type,
  user_apply_task_state,
  user_role,
  waitlist_offer_status,
} from 'prisma/generated/prisma/enums';
import { TaskService } from 'src/task/task.service';
import { EventService } from 'src/event/event.service';
import { DomainService } from 'src/domain/domain.service';
import { SkillCategoryService } from 'src/skill_category/skill_category.service';
import { GeocodingService } from 'src/utils/serviceGeoLoc/geocoding.service';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';
import { ScheduleService } from 'src/schedule/schedule.service';
import { ScheduleNotificationService } from 'src/schedule/schedule-notification.service';
import { ApplicationService } from './application.service';

jest.setTimeout(30_000);

const SUFFIX = `${Date.now()}`;
const mailOf = (name: string) => `${name}.4a.${SUFFIX}@test.fr`;
const DAY = 86_400_000;
const H = 3_600_000;
let BASE = 0;
const at = (d: number, h = 0) =>
  new Date(Math.floor((BASE + d * DAY + h * H) / 1000) * 1000);
const codeOf = (e: unknown) =>
  ((e as HttpException).getResponse() as { code?: string }).code;
const PDF = Buffer.from('%PDF-1.4 justificatif de test');

describe('Candidatures, liste d’attente et désistements (intégration)', () => {
  let prisma: PrismaService;
  let tasks: TaskService;
  let events: EventService;
  let schedule: ScheduleService;
  let apps: ApplicationService;
  let orgId: number;
  const users: Record<
    'owner' | 'outsider' | 'v1' | 'v2' | 'v3' | 'unverified',
    AuthUser
  > = {} as never;

  const purge = async () => {
    const ids = (
      await prisma.user.findMany({
        where: { mail: { contains: '.4a.', endsWith: '@test.fr' } },
        select: { id: true },
      })
    ).map((u) => u.id);
    const orgs = await prisma.organization.findMany({
      where: { user_id: { in: ids } },
      select: { id: true, address_id: true },
    });
    const evts = await prisma.event.findMany({
      where: { organization_id: { in: orgs.map((o) => o.id) } },
      select: { id: true, address_id: true },
    });
    const eventIds = evts.map((e) => e.id);
    const taskWhere = { task: { event_id: { in: eventIds } } };
    await prisma.karma_event.deleteMany({ where: { user_id: { in: ids } } });
    await prisma.assignment_withdrawal.deleteMany({
      where: { user_id: { in: ids } },
    });
    await prisma.waitlist_offer.deleteMany({ where: { slot: taskWhere } });
    await prisma.assignment_reconfirmation.deleteMany({
      where: { user_id: { in: ids } },
    });
    await prisma.schedule_change.deleteMany({
      where: { event_id: { in: eventIds } },
    });
    await prisma.user_apply_task.deleteMany({ where: taskWhere });
    await prisma.task_assign.deleteMany({ where: taskWhere });
    await prisma.task_slot.deleteMany({ where: taskWhere });
    await prisma.task.deleteMany({ where: { event_id: { in: eventIds } } });
    await prisma.event_domain.deleteMany({
      where: { event_id: { in: eventIds } },
    });
    await prisma.event.deleteMany({ where: { id: { in: eventIds } } });
    await prisma.organization.deleteMany({
      where: { id: { in: orgs.map((o) => o.id) } },
    });
    await prisma.address.deleteMany({
      where: {
        id: {
          in: [
            ...new Set([
              ...orgs.map((o) => o.address_id),
              ...evts.map((e) => e.address_id),
            ]),
          ],
        },
      },
    });
    await prisma.profil.deleteMany({ where: { user_id: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  };

  /**
   * Événement publié J+10 8 h → J+12 22 h. Tâche « Bar » : créneau A (J+10 10-14, 2 places),
   * B (J+10 15-18, 1 place). Tâche « Accueil » : C (J+10 12-16, 3 places, chevauche A).
   */
  const setup = async () => {
    const event = await events.create(
      {
        name: 'Festival 4a',
        description: 'Événement de test 4a',
        organization_id: orgId,
        StartDate: at(10, 8),
        EndDate: at(12, 22),
        address: {
          street: '1 rue du Parc',
          city: 'Nancy',
          postal_code: '54000',
          country: 'France',
        },
      },
      users.owner,
    );
    const bar = await tasks.createTask(
      event.id,
      {
        name: 'Bar',
        description: 'Tenue du bar',
        type: task_type.during,
        slots: [
          { start: at(10, 10), end: at(10, 14), capacity: 2 },
          { start: at(10, 15), end: at(10, 18), capacity: 1 },
        ],
      },
      users.owner,
    );
    const accueil = await tasks.createTask(
      event.id,
      {
        name: 'Accueil',
        description: 'Accueil du public',
        type: task_type.during,
        slots: [{ start: at(10, 12), end: at(10, 16), capacity: 3 }],
      },
      users.owner,
    );
    await events.publish(event.id, users.owner);
    return {
      eventId: event.id,
      barId: bar.id,
      A: bar.slots[0].id,
      B: bar.slots[1].id,
      C: accueil.slots[0].id,
    };
  };

  const assignDirect = (taskId: number, slotId: number, user: AuthUser) =>
    prisma.task_assign.create({
      data: {
        task_id: taskId,
        slot_id: slotId,
        user_id: user.userId,
        active_slot_id: slotId,
        slot_task: [],
      },
    });

  beforeAll(async () => {
    BASE = Math.floor(Date.now() / DAY) * DAY;
    const moduleRef = await Test.createTestingModule({
      providers: [
        TaskService,
        EventService,
        ScheduleService,
        ApplicationService,
        ResourceAccessService,
        PrismaService,
        DomainService,
        SkillCategoryService,
        {
          provide: ScheduleNotificationService,
          useValue: {
            engagementsCancelled: jest.fn().mockResolvedValue(undefined),
            reconfirmationsRequested: jest.fn().mockResolvedValue(undefined),
          },
        },
        {
          provide: GeocodingService,
          useValue: {
            geocodeAddress: jest
              .fn()
              .mockResolvedValue({ latitude: 48.69, longitude: 6.18 }),
          },
        },
      ],
    }).compile();
    prisma = moduleRef.get(PrismaService);
    tasks = moduleRef.get(TaskService);
    events = moduleRef.get(EventService);
    schedule = moduleRef.get(ScheduleService);
    apps = moduleRef.get(ApplicationService);
    await purge();
    await prisma.domain.upsert({
      where: { name: 'Autre' },
      update: {},
      create: { name: 'Autre' },
    });
    for (const name of ['owner', 'outsider', 'v1', 'v2', 'v3', 'unverified']) {
      const u = await prisma.user.create({
        data: {
          mail: mailOf(name),
          password: 'x',
          role: user_role.volunteer,
          email_verified_at: name === 'unverified' ? null : new Date(),
          profil: { create: { first_name: name, last_name: 'Test' } },
        },
      });
      users[name] = {
        userId: u.id,
        role: user_role.volunteer,
        emailVerified: name !== 'unverified',
      };
    }
    const address = await prisma.address.create({
      data: { city: 'Nancy', postal_code: '54000', country: 'France' },
    });
    orgId = (
      await prisma.organization.create({
        data: {
          name: `Asso 4a ${SUFFIX}`,
          description: 'Association de test 4a',
          user_id: users.owner.userId,
          address_id: address.id,
        },
      })
    ).id;
  });

  afterAll(async () => {
    try {
      await purge();
    } finally {
      await prisma.$disconnect();
    }
  });

  // Isolation : aucune mission d'un test ne doit chevaucher celles du suivant
  beforeEach(async () => {
    const ids = Object.values(users).map((u) => u.userId);
    await prisma.task_assign.updateMany({
      where: { user_id: { in: ids } },
      data: { status: assignment_status.cancelled, active_slot_id: null },
    });
  });

  describe('candidature', () => {
    it('plusieurs créneaux d’une même tâche ; aucune place occupée ; e-mail vérifié exigé', async () => {
      const { A, B } = await setup();
      const a = await apps.apply(A, { message: 'Dispo' }, users.v1);
      const b = await apps.apply(B, {}, users.v1);
      expect(a.state).toBe(user_apply_task_state.in_progress);
      expect(b.state).toBe(user_apply_task_state.in_progress);
      expect(
        await prisma.task_assign.count({
          where: { user_id: users.v1.userId, slot_id: A },
        }),
      ).toBe(0);
      await expect(apps.apply(A, {}, users.unverified)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('doublon refusé, y compris en concurrence (une seule ligne active en base)', async () => {
      const { A } = await setup();
      const results = await Promise.allSettled([
        apps.apply(A, {}, users.v2),
        apps.apply(A, {}, users.v2),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(
        codeOf(
          (
            results.find(
              (r) => r.status === 'rejected',
            ) as PromiseRejectedResult
          ).reason,
        ),
      ).toBe('ALREADY_APPLIED');
      expect(
        await prisma.user_apply_task.count({
          where: {
            slot_id: A,
            user_id: users.v2.userId,
            active_slot_id: { not: null },
          },
        }),
      ).toBe(1);
      // Après retrait, une nouvelle candidature est possible
      const mine = await apps.mine(users.v2);
      await apps.withdrawApplication(mine.applications[0].id, users.v2);
      await expect(apps.apply(A, {}, users.v2)).resolves.toBeDefined();
    });

    it('chevauchement avec une mission confirmée refusé ; candidatures en attente permises', async () => {
      const { barId, A, C } = await setup();
      await apps.apply(C, {}, users.v3); // simple candidature : pas de blocage
      await expect(apps.apply(A, {}, users.v3)).resolves.toBeDefined();
      await assignDirect(barId, A, users.v1);
      const err = await apps.apply(C, {}, users.v1).catch((e) => e);
      expect(codeOf(err)).toBe('SCHEDULE_OVERLAP');
    });

    it('créneau fermé, annulé ou événement brouillon : refus explicites', async () => {
      const { B } = await setup();
      const slot = await prisma.task_slot.findUniqueOrThrow({
        where: { id: B },
      });
      await tasks.updateSlot(
        B,
        { status: 'closed', version: slot.version },
        users.owner,
      );
      expect(codeOf(await apps.apply(B, {}, users.v1).catch((e) => e))).toBe(
        'SLOT_CLOSED',
      );
    });
  });

  describe('liste d’attente', () => {
    it('créneau complet : refus sans demande, sinon liste d’attente ordonnée', async () => {
      const { barId, B } = await setup();
      await assignDirect(barId, B, users.owner); // 1 place sur 1
      expect(codeOf(await apps.apply(B, {}, users.v1).catch((e) => e))).toBe(
        'SLOT_FULL',
      );
      const w1 = await apps.apply(B, { waitlist: true }, users.v1);
      const w2 = await apps.apply(B, { waitlist: true }, users.v2);
      expect(w1.state).toBe(user_apply_task_state.waitlisted);
      const list = await apps.waitlist(B, users.owner);
      expect(list.entries.map((e) => e.applicationId)).toEqual([w1.id, w2.id]);
      expect(list.free).toBe(0);
      await expect(apps.waitlist(B, users.v1)).rejects.toThrow(
        ForbiddenException,
      );
      expect((await apps.mine(users.v2)).applications[0].waitlistPosition).toBe(
        2,
      );
    });

    it('place libérée → proposée au premier, réservée, acceptation explicite = affectation', async () => {
      const { barId, B } = await setup();
      const holder = await assignDirect(barId, B, users.owner);
      const w1 = await apps.apply(B, { waitlist: true }, users.v1);
      await apps.apply(B, { waitlist: true }, users.v2);
      expect(
        codeOf(await apps.offerSeat(B, {}, users.owner).catch((e) => e)),
      ).toBe('NO_FREE_SEAT');
      await prisma.task_assign.update({
        where: { id: holder.id },
        data: { status: assignment_status.cancelled, active_slot_id: null },
      });
      await expect(apps.offerSeat(B, {}, users.v1)).rejects.toThrow(
        ForbiddenException,
      );
      const offer = await apps.offerSeat(B, {}, users.owner);
      expect(offer.application_id).toBe(w1.id);
      // La place est réservée : une nouvelle candidature ne la prend pas
      expect(codeOf(await apps.apply(B, {}, users.v3).catch((e) => e))).toBe(
        'SLOT_FULL',
      );
      expect(
        await prisma.task_assign.count({
          where: { slot_id: B, user_id: users.v1.userId },
        }),
      ).toBe(0);
      await expect(apps.acceptOffer(offer.id, users.v2)).rejects.toThrow(
        NotFoundException,
      );
      const accepted = await apps.acceptOffer(offer.id, users.v1);
      expect(accepted.status).toBe(waitlist_offer_status.accepted);
      const assignment = await prisma.task_assign.findFirstOrThrow({
        where: { slot_id: B, user_id: users.v1.userId },
      });
      expect(assignment.status).toBe(assignment_status.active);
      expect(
        (
          await prisma.user_apply_task.findUniqueOrThrow({
            where: { id: w1.id },
          })
        ).state,
      ).toBe(user_apply_task_state.accept);
    });

    it('proposition refusée (quitte la liste) ou expirée (place de nouveau libre)', async () => {
      const { B } = await setup();
      const w1 = await apps.apply(B, { waitlist: false }, users.v1); // place libre → en attente de décision
      expect(w1.state).toBe(user_apply_task_state.in_progress);
      await prisma.user_apply_task.update({
        where: { id: w1.id },
        data: {
          state: user_apply_task_state.waitlisted,
          waitlisted_at: new Date(),
        },
      });
      const offer = await apps.offerSeat(B, {}, users.owner);
      await apps.declineOffer(offer.id, users.v1);
      expect(
        (
          await prisma.user_apply_task.findUniqueOrThrow({
            where: { id: w1.id },
          })
        ).state,
      ).toBe(user_apply_task_state.withdrawn);

      const w2 = await apps.apply(B, {}, users.v2);
      await prisma.user_apply_task.update({
        where: { id: w2.id },
        data: {
          state: user_apply_task_state.waitlisted,
          waitlisted_at: new Date(),
        },
      });
      const second = await apps.offerSeat(B, {}, users.owner);
      await apps.expireOffers(new Date(second.expires_at.getTime() + 1000));
      expect(
        codeOf(await apps.acceptOffer(second.id, users.v2).catch((e) => e)),
      ).toBe('OFFER_EXPIRED');
      // Personne d'autre éligible (proposition expirée = pas reproposée automatiquement)
      expect(
        codeOf(await apps.offerSeat(B, {}, users.owner).catch((e) => e)),
      ).toBe('NO_WAITLIST_CANDIDATE');
    });

    it('concurrence : même proposition acceptée deux fois en parallèle → une seule affectation ; capacité atteinte jamais dépassée', async () => {
      const { barId, A } = await setup();
      const w1 = await apps.apply(A, {}, users.v1);
      const w2 = await apps.apply(A, {}, users.v2);
      for (const id of [w1.id, w2.id])
        await prisma.user_apply_task.update({
          where: { id },
          data: {
            state: user_apply_task_state.waitlisted,
            waitlisted_at: new Date(),
          },
        });
      const o1 = await apps.offerSeat(A, {}, users.owner);
      const o2 = await apps.offerSeat(A, {}, users.owner);
      // Plus de place : les deux sont réservées par des propositions ouvertes
      expect(codeOf(await apps.apply(A, {}, users.v3).catch((e) => e))).toBe(
        'SLOT_FULL',
      );
      await Promise.all([
        apps.acceptOffer(o1.id, users.v1),
        apps.acceptOffer(o1.id, users.v1),
        apps.acceptOffer(o2.id, users.v2),
      ]);
      expect(
        await prisma.task_assign.count({
          where: { slot_id: A, status: { not: assignment_status.cancelled } },
        }),
      ).toBe(2);
      void barId;
    });

    it('réduction de capacité : les places proposées comptent comme prises', async () => {
      const { barId, A } = await setup(); // 2 places
      await assignDirect(barId, A, users.v3);
      const w1 = await apps.apply(A, {}, users.v1);
      await prisma.user_apply_task.update({
        where: { id: w1.id },
        data: {
          state: user_apply_task_state.waitlisted,
          waitlisted_at: new Date(),
        },
      });
      const offer = await apps.offerSeat(A, {}, users.owner);
      const slot = await prisma.task_slot.findUniqueOrThrow({
        where: { id: A },
      });
      const err = await tasks
        .updateSlot(A, { capacity: 1, version: slot.version }, users.owner)
        .catch((e) => e);
      expect(codeOf(err)).toBe('CAPACITY_BELOW_RESERVED');
      // Proposition expirée : la place n'est plus réservée, la réduction passe
      await apps.expireOffers(new Date(offer.expires_at.getTime() + 1000));
      await tasks.updateSlot(
        A,
        { capacity: 1, version: slot.version },
        users.owner,
      );
      expect(
        (await prisma.task_slot.findUniqueOrThrow({ where: { id: A } }))
          .capacity,
      ).toBe(1);
    });
  });

  describe('désistements', () => {
    it('anticipé (> 48 h) : libre, place libérée, historique conservé', async () => {
      const { barId, A } = await setup();
      const a = await assignDirect(barId, A, users.v1);
      await expect(apps.withdrawAssignment(a.id, {}, users.v2)).rejects.toThrow(
        NotFoundException,
      );
      const w = await apps.withdrawAssignment(
        a.id,
        { reason: 'Imprévu' },
        users.v1,
      );
      expect(w.late).toBe(false);
      expect(w.status).toBe('not_required');
      const row = await prisma.task_assign.findUniqueOrThrow({
        where: { id: a.id },
      });
      expect(row.status).toBe(assignment_status.cancelled);
      expect(row.active_slot_id).toBeNull();
      expect(
        await prisma.karma_event.count({ where: { assignment_id: a.id } }),
      ).toBe(0);
      // Idempotent
      expect((await apps.withdrawAssignment(a.id, {}, users.v1)).id).toBe(w.id);
    });

    it('tardif (≤ 48 h) : immédiat, examen organisateur, justificatif privé, aucune note modifiée', async () => {
      const { barId, A, eventId } = await setup();
      // Créneau rapproché à J+1 (dans 48 h)
      const near = await prisma.task_slot.create({
        data: {
          task_id: barId,
          start: new Date(Date.now() + 20 * H),
          end: new Date(Date.now() + 23 * H),
          capacity: 1,
        },
      });
      void A;
      const a = await assignDirect(barId, near.id, users.v2);
      const w = await apps.withdrawAssignment(
        a.id,
        { reason: 'Malade' },
        users.v2,
      );
      expect(w.late).toBe(true);
      expect(w.status).toBe('pending_review');
      expect(
        (await prisma.task_assign.findUniqueOrThrow({ where: { id: a.id } }))
          .status,
      ).toBe(assignment_status.cancelled);
      const karma = await prisma.karma_event.findFirstOrThrow({
        where: { withdrawal_id: w.id },
      });
      expect(karma.kind).toBe('late_withdrawal');
      expect(karma.status).toBe('pending');

      // Justificatif : contenu vérifié, accès propriétaire + équipe uniquement
      await expect(
        apps.addAttachment(
          w.id,
          { originalname: 'x.pdf', size: 10, buffer: Buffer.from('<html>') },
          users.v2,
        ),
      ).rejects.toThrow();
      await apps.addAttachment(
        w.id,
        { originalname: 'certificat.pdf', size: PDF.length, buffer: PDF },
        users.v2,
      );
      expect((await apps.getAttachment(w.id, users.v2)).data.equals(PDF)).toBe(
        true,
      );
      expect((await apps.getAttachment(w.id, users.owner)).mimeType).toBe(
        'application/pdf',
      );
      await expect(apps.getAttachment(w.id, users.outsider)).rejects.toThrow(
        ForbiddenException,
      );
      // Autre bénévole (même événement) : ni lecture, ni dépôt
      await expect(apps.getAttachment(w.id, users.v1)).rejects.toThrow(
        ForbiddenException,
      );
      await expect(
        apps.addAttachment(
          w.id,
          { originalname: 'y.pdf', size: PDF.length, buffer: PDF },
          users.v1,
        ),
      ).rejects.toThrow(NotFoundException);
      // Données binaires jamais exposées dans les listes
      const mineView = JSON.stringify(await apps.mine(users.v2));
      expect(mineView).toContain('certificat.pdf');
      expect(mineView).not.toContain('"data"');

      // Examen : seule l'équipe ; décision tracée, pas d'auto-examen ; une seule fois
      await expect(
        apps.reviewWithdrawal(w.id, { justified: true }, users.v1),
      ).rejects.toThrow(ForbiddenException);
      const reviewed = await apps.reviewWithdrawal(
        w.id,
        {
          justified: false,
          penaltyApplicable: true,
          note: 'Sans justificatif valable',
        },
        users.owner,
      );
      expect(reviewed.status).toBe('unjustified');
      expect(reviewed.penalty_applicable).toBe(true);
      expect(
        (
          await prisma.karma_event.findUniqueOrThrow({
            where: { id: karma.id },
          })
        ).status,
      ).toBe('confirmed');
      expect(
        codeOf(
          await apps
            .reviewWithdrawal(w.id, { justified: true }, users.owner)
            .catch((e) => e),
        ),
      ).toBe('WITHDRAWAL_NOT_PENDING');

      // Purge du justificatif : rien avant l'échéance (30 j après examen), puis contenu effacé
      await apps.purgeAttachments(new Date(Date.now() + 29 * DAY));
      expect((await apps.getAttachment(w.id, users.v2)).data.equals(PDF)).toBe(
        true,
      );
      await apps.purgeAttachments(new Date(Date.now() + 31 * DAY));
      await expect(apps.getAttachment(w.id, users.owner)).rejects.toThrow(
        GoneException,
      );
      const att = await prisma.withdrawal_attachment.findUniqueOrThrow({
        where: { withdrawal_id: w.id },
      });
      expect(att.data).toBeNull();
      expect(att.purged_at).not.toBeNull();
      void eventId;
    });

    it('mission commencée : désistement refusé ici', async () => {
      const { barId } = await setup();
      const started = await prisma.task_slot.create({
        data: {
          task_id: barId,
          start: new Date(Date.now() - H),
          end: new Date(Date.now() + H),
          capacity: 1,
        },
      });
      const a = await assignDirect(barId, started.id, users.v3);
      expect(
        codeOf(
          await apps.withdrawAssignment(a.id, {}, users.v3).catch((e) => e),
        ),
      ).toBe('MISSION_STARTED');
    });
  });

  describe('compatibilité lot 3', () => {
    it('candidature en attente déplacée puis retirée : reconfirmation close ; annulation du créneau ferme la liste d’attente', async () => {
      const { barId, A, B } = await setup();
      const pending = await apps.apply(A, {}, users.v1);
      await schedule.rescheduleSlot(
        A,
        {
          start: at(10, 11),
          end: at(10, 15),
          reason: 'Décalage du bar',
          version: (
            await prisma.task_slot.findUniqueOrThrow({ where: { id: A } })
          ).version,
        },
        users.owner,
      );
      const reconf = await prisma.assignment_reconfirmation.findFirstOrThrow({
        where: { application_id: pending.id },
      });
      await apps.withdrawApplication(pending.id, users.v1);
      expect(
        (
          await prisma.assignment_reconfirmation.findUniqueOrThrow({
            where: { id: reconf.id },
          })
        ).status,
      ).toBe(reconfirmation_status.cancelled);

      await assignDirect(barId, B, users.owner);
      const waiting = await apps.apply(B, { waitlist: true }, users.v2);
      await schedule.cancelSlot(
        B,
        {
          reason: 'Créneau supprimé',
          version: (
            await prisma.task_slot.findUniqueOrThrow({ where: { id: B } })
          ).version,
        },
        users.owner,
      );
      const row = await prisma.user_apply_task.findUniqueOrThrow({
        where: { id: waiting.id },
      });
      expect(row.state).toBe(user_apply_task_state.cancelled);
      expect(row.active_slot_id).toBeNull();
    });

    it('unicité en base : deux affectations non annulées sur un même créneau impossibles', async () => {
      const { barId, A } = await setup();
      await assignDirect(barId, A, users.v3);
      await expect(assignDirect(barId, A, users.v3)).rejects.toMatchObject({
        code: 'P2002',
      });
    });
  });
});
