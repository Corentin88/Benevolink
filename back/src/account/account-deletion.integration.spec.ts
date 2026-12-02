/**
 * Jalon 2d — suppression de compte (BL-IDENT-04) et catalogue de compétences, sur benevolink_test.
 * Vrais AccountDeletionService / SkillService / ProfilService / SessionService / Prisma ;
 * MailService simulé (aucun envoi).
 */
import { Test } from '@nestjs/testing';
import { HttpException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { PrismaService } from 'prisma/prisma.service';
import {
  organization_status,
  ownership_transfer_status,
  skill_status,
  task_status,
  task_type,
  user_apply_task_state,
  user_role,
  user_token_type,
} from 'prisma/generated/prisma/enums';
import {
  AccountDeletionService,
  DELETED_LAST_NAME,
  deletedMailOf,
} from './account-deletion.service';
import { SessionService, credentialVersion } from 'src/auth/session.service';
import { MailService } from 'src/mail/mail.service';
import { SkillService } from 'src/skill/skill.service';
import { ProfilService } from 'src/profil/profil.service';
import { AddressService } from 'src/address/address.service';

const SUFFIX = `${Date.now()}`;
const mailOf = (name: string) => `${name}.2d.${SUFFIX}@test.fr`;
const DAY = 24 * 60 * 60 * 1000;

const errorOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    const e = error as HttpException;
    return {
      status: e.getStatus?.(),
      body: e.getResponse?.() as { code?: string; organizations?: unknown[] },
    };
  }
  throw new Error('Une erreur était attendue');
};

// Anonymisation : transaction sur toutes les tables du compte (chat 7b-7g compris)
jest.setTimeout(30_000);

describe('Suppression de compte et catalogue de compétences (intégration)', () => {
  let prisma: PrismaService;
  let deletion: AccountDeletionService;
  let sessions: SessionService;
  let skills: SkillService;
  let profils: ProfilService;
  let orgAddressId: number;
  const domainName = `Domaine 2d ${SUFFIX}`;
  const mail = { send: jest.fn().mockResolvedValue(true), appLink: jest.fn() };
  const createdUsers: number[] = [];

  const createUser = async (
    name: string,
    role: user_role = user_role.volunteer,
  ) => {
    const u = await prisma.user.create({
      data: {
        mail: mailOf(name),
        password: await argon2.hash('mdp-test'),
        role,
        refreshToken: 'hash-session',
        email_verified_at: new Date(),
        profil: {
          create: {
            first_name: name,
            last_name: 'Test',
            description: 'Description privée',
            phone_number: '0600000000',
            profil_picture: 'https://example.org/photo.png',
            address: {
              create: { city: 'Metz', postal_code: '57000', country: 'France' },
            },
          },
        },
      },
    });
    createdUsers.push(u.id);
    return u;
  };

  const createOrganization = (ownerId: number, name: string) =>
    prisma.organization.create({
      data: {
        name: `${name} ${SUFFIX}`,
        description: 'Association de test 2d',
        user_id: ownerId,
        address_id: orgAddressId,
      },
    });

  /** Événement publié avec une tâche (passée ou à venir) */
  const createTask = async (organizationId: number, startInMs: number) => {
    const start = new Date(Date.now() + startInMs);
    const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);
    const event = await prisma.event.create({
      data: {
        name: 'Événement 2d',
        start,
        end,
        status: startInMs > 0 ? 'published' : 'end',
        address_id: orgAddressId,
        organization_id: organizationId,
      },
    });
    return prisma.task.create({
      data: {
        name: 'Tâche 2d',
        description: 'Tâche de test',
        status: task_status.in_progress,
        type: task_type.during,
        number_of_volunteer: 2,
        start,
        end,
        event_id: event.id,
        slot_task: {},
      },
    });
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        PrismaService,
        AccountDeletionService,
        SessionService,
        SkillService,
        ProfilService,
        { provide: MailService, useValue: mail },
        { provide: AddressService, useValue: {} },
      ],
    }).compile();
    prisma = moduleRef.get(PrismaService);
    deletion = moduleRef.get(AccountDeletionService);
    sessions = moduleRef.get(SessionService);
    skills = moduleRef.get(SkillService);
    profils = moduleRef.get(ProfilService);
    const address = await prisma.address.create({
      data: { city: 'Nancy', postal_code: '54000', country: 'France' },
    });
    orgAddressId = address.id;
    await prisma.domain.create({ data: { name: domainName } });
  });

  afterAll(async () => {
    try {
      const orgs = await prisma.organization.findMany({
        where: { name: { endsWith: SUFFIX } },
        select: { id: true },
      });
      const orgIds = orgs.map((o) => o.id);
      const events = await prisma.event.findMany({
        where: { organization_id: { in: orgIds } },
        select: { id: true },
      });
      const eventIds = events.map((e) => e.id);
      const tasks = await prisma.task.findMany({
        where: { event_id: { in: eventIds } },
        select: { id: true },
      });
      const taskIds = tasks.map((t) => t.id);
      await prisma.feedback_organization.deleteMany({
        where: { task_id: { in: taskIds } },
      });
      await prisma.task_assign.deleteMany({
        where: { task_id: { in: taskIds } },
      });
      await prisma.user_apply_task.deleteMany({
        where: { task_id: { in: taskIds } },
      });
      await prisma.task_slot.deleteMany({
        where: { task_id: { in: taskIds } },
      });
      await prisma.task_skill_category.deleteMany({
        where: { task: { id: { in: taskIds } } },
      });
      await prisma.task.deleteMany({ where: { id: { in: taskIds } } });
      await prisma.event.deleteMany({ where: { id: { in: eventIds } } });
      await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
      const ids = [
        ...createdUsers,
        ...(
          await prisma.user.findMany({
            where: { mail: { contains: `.2d.${SUFFIX}` } },
            select: { id: true },
          })
        ).map((u) => u.id),
      ];
      const addresses = await prisma.profil.findMany({
        where: { user_id: { in: ids } },
        select: { address_id: true },
      });
      await prisma.user_skill.deleteMany({ where: { user_id: { in: ids } } });
      await prisma.profil.deleteMany({ where: { user_id: { in: ids } } });
      await prisma.user.deleteMany({ where: { id: { in: ids } } });
      await prisma.address.deleteMany({
        where: {
          id: {
            in: [
              orgAddressId,
              ...addresses
                .map((a) => a.address_id)
                .filter((a): a is number => !!a),
            ],
          },
        },
      });
      await prisma.skill.deleteMany({ where: { name: { contains: SUFFIX } } });
      await prisma.domain.deleteMany({ where: { name: domainName } });
    } finally {
      await prisma.$disconnect();
    }
  });

  describe('protections', () => {
    it('compte administrateur protégé : 403 ADMIN_ACCOUNT_PROTECTED, rien n’est modifié', async () => {
      const admin = await createUser('admin', user_role.admin);
      const { status, body } = await errorOf(deletion.deleteAccount(admin.id));
      expect(status).toBe(403);
      expect(body.code).toBe('ADMIN_ACCOUNT_PROTECTED');
      const after = await prisma.user.findUniqueOrThrow({
        where: { id: admin.id },
      });
      expect(after.mail).toBe(admin.mail);
      expect(after.deleted_at).toBeNull();
      await expect(deletion.preview(admin.id)).resolves.toMatchObject({
        isAdmin: true,
      });
    });

    it('propriétaire d’une association active : résolution explicite exigée', async () => {
      const owner = await createUser('proprio');
      const org = await createOrganization(owner.id, 'Asso proprio');
      const preview = await deletion.preview(owner.id);
      expect(preview.ownedOrganizations).toEqual([
        expect.objectContaining({ id: org.id, requiresResolution: true }),
      ]);

      const refused = await errorOf(deletion.deleteAccount(owner.id));
      expect(refused.status).toBe(409);
      expect(refused.body.code).toBe('OWNED_ORGANIZATIONS');

      // Archivage impossible tant qu'un événement publié est à venir
      await createTask(org.id, 3 * DAY);
      const blocked = await errorOf(
        deletion.deleteAccount(owner.id, { archiveOwnedOrganizations: true }),
      );
      expect(blocked.status).toBe(409);
      expect(blocked.body.code).toBe('ORGANIZATION_HAS_UPCOMING_EVENTS');
      const untouched = await prisma.user.findUniqueOrThrow({
        where: { id: owner.id },
      });
      expect(untouched.deleted_at).toBeNull();
      await expect(
        prisma.organization.findUniqueOrThrow({ where: { id: org.id } }),
      ).resolves.toMatchObject({ status: organization_status.active });
    });

    it('après transfert accepté, la suppression ne demande plus rien', async () => {
      const oldOwner = await createUser('ancien-proprio');
      const newOwner = await createUser('nouveau-proprio');
      const org = await createOrganization(oldOwner.id, 'Asso transferee');
      await prisma.organization.update({
        where: { id: org.id },
        data: { user_id: newOwner.id },
      });
      await expect(deletion.deleteAccount(oldOwner.id)).resolves.toEqual({
        deleted: true,
        archivedOrganizations: [],
      });
      await expect(
        prisma.organization.findUniqueOrThrow({ where: { id: org.id } }),
      ).resolves.toMatchObject({
        user_id: newOwner.id,
        status: organization_status.active,
      });
    });
  });

  describe('anonymisation', () => {
    it('données personnelles effacées, historique conservé, liens en attente annulés', async () => {
      const u = await createUser('supprime');
      const owner = await createUser('autre-proprio');
      const ownOrg = await createOrganization(u.id, 'Asso a archiver');
      const managed = await createOrganization(owner.id, 'Asso geree');
      await prisma.organization_manager.create({
        data: { organization_id: managed.id, user_id: u.id },
      });
      const pastTask = await createTask(managed.id, -10 * DAY);
      const futureTask = await createTask(managed.id, 5 * DAY);
      // L'événement à venir appartient à l'association gérée, pas à celle possédée
      await prisma.task_assign.createMany({
        data: [
          { task_id: pastTask.id, user_id: u.id, slot_task: {} },
          { task_id: futureTask.id, user_id: u.id, slot_task: {} },
        ],
      });
      await prisma.user_apply_task.create({
        data: {
          task_id: futureTask.id,
          user_id: u.id,
          state: user_apply_task_state.in_progress,
          slot_task: {},
        },
      });
      // Désistement tardif passé avec justificatif (lot 4a)
      const pastSlot = await prisma.task_slot.create({
        data: {
          task_id: pastTask.id,
          start: new Date(Date.now() - 10 * DAY),
          end: new Date(Date.now() - 10 * DAY + 3600_000),
          capacity: 1,
        },
      });
      const withdrawnAssign = await prisma.task_assign.create({
        data: {
          task_id: pastTask.id,
          user_id: u.id,
          slot_id: pastSlot.id,
          status: 'cancelled',
          slot_task: {},
        },
      });
      const withdrawal = await prisma.assignment_withdrawal.create({
        data: {
          assignment_id: withdrawnAssign.id,
          user_id: u.id,
          slot_id: pastSlot.id,
          hours_before: 10,
          late: true,
          reason: 'Motif personnel',
          status: 'pending_review',
          attachment: {
            create: {
              file_name: 'certificat.pdf',
              mime_type: 'application/pdf',
              size: 4,
              sha256: '0'.repeat(64),
              data: new Uint8Array([1, 2, 3, 4]),
              purge_after: new Date(Date.now() + 60 * DAY),
            },
          },
        },
      });
      await prisma.feedback_organization.create({
        data: { task_id: pastTask.id, user_id: u.id, recommendation: true },
      });
      await prisma.organization_invitation.create({
        data: {
          organization_id: managed.id,
          mail: u.mail,
          invited_by_id: owner.id,
          expires_at: new Date(Date.now() + DAY),
        },
      });
      const transfer = await prisma.organization_ownership_transfer.create({
        data: {
          organization_id: managed.id,
          from_user_id: owner.id,
          to_user_id: u.id,
        },
      });
      await profils.replaceMySkills(u.id, [
        { name: `Logistique ${SUFFIX}`, level: 3 },
      ]);
      await profils.replaceMyDomains(u.id, [domainName]);
      await prisma.user_token.create({
        data: {
          user_id: u.id,
          type: user_token_type.password_reset,
          token_hash: `h2d${SUFFIX}`.padEnd(64, '0'),
          expires_at: new Date(Date.now() + DAY),
        },
      });
      const addressId = (
        await prisma.profil.findFirstOrThrow({ where: { user_id: u.id } })
      ).address_id!;

      const preview = await deletion.preview(u.id);
      expect(preview).toMatchObject({
        isAdmin: false,
        upcomingAssignments: 1,
        pendingApplications: 1,
        pastMissions: 1,
        managedOrganizations: [{ id: managed.id, name: managed.name }],
      });

      await expect(
        deletion.deleteAccount(u.id, { archiveOwnedOrganizations: true }),
      ).resolves.toEqual({ deleted: true, archivedOrganizations: [ownOrg.id] });

      const after = await prisma.user.findUniqueOrThrow({
        where: { id: u.id },
        include: { profil: true },
      });
      expect(after).toMatchObject({
        mail: deletedMailOf(u.id),
        refreshToken: null,
        email_verified_at: null,
        role: user_role.volunteer,
      });
      expect(after.deleted_at).toBeInstanceOf(Date);
      expect(after.profil[0]).toMatchObject({
        last_name: DELETED_LAST_NAME,
        description: null,
        phone_number: null,
        profil_picture: null,
        address_id: null,
      });
      await expect(
        prisma.address.count({ where: { id: addressId } }),
      ).resolves.toBe(0);
      // Connexion impossible, session révoquée
      await expect(argon2.verify(after.password, 'mdp-test')).rejects.toThrow();
      await expect(
        // Même avec la version actuelle des identifiants : compte supprimé, session close
        sessions.isActive({
          userId: u.id,
          role: user_role.volunteer,
          sv: credentialVersion(after.password),
        }),
      ).resolves.toBeNull();

      for (const count of await Promise.all([
        prisma.user_skill.count({ where: { user_id: u.id } }),
        prisma.user_domain.count({ where: { user_id: u.id } }),
        prisma.user_token.count({ where: { user_id: u.id } }),
        prisma.organization_manager.count({ where: { user_id: u.id } }),
        prisma.user_apply_task.count({ where: { user_id: u.id } }),
        prisma.task_assign.count({
          where: { user_id: u.id, task_id: futureTask.id },
        }),
      ])) {
        expect(count).toBe(0);
      }
      // Compétence proposée par ce seul compte : retirée du catalogue (minimisation)
      await expect(
        prisma.skill.count({ where: { name: `Logistique ${SUFFIX}` } }),
      ).resolves.toBe(0);
      // Historique conservé, rattaché au compte anonymisé
      await expect(
        prisma.task_assign.count({
          where: { user_id: u.id, task_id: pastTask.id },
        }),
      ).resolves.toBe(2); // mission réalisée + mission dont il s'est désisté
      await expect(
        prisma.feedback_organization.count({ where: { user_id: u.id } }),
      ).resolves.toBe(1);
      // Désistement conservé (décision), motif et justificatif effacés
      const keptWithdrawal =
        await prisma.assignment_withdrawal.findUniqueOrThrow({
          where: { id: withdrawal.id },
          include: { attachment: true },
        });
      expect(keptWithdrawal.reason).toBeNull();
      expect(keptWithdrawal.attachment?.data).toBeNull();
      expect(keptWithdrawal.attachment?.purged_at).toBeInstanceOf(Date);
      await expect(
        prisma.organization.findUniqueOrThrow({ where: { id: ownOrg.id } }),
      ).resolves.toMatchObject({
        user_id: u.id,
        status: organization_status.archived,
      });
      await expect(
        prisma.organization.findUniqueOrThrow({ where: { id: managed.id } }),
      ).resolves.toMatchObject({ status: organization_status.active });
      await expect(
        prisma.organization_ownership_transfer.findUniqueOrThrow({
          where: { id: transfer.id },
        }),
      ).resolves.toMatchObject({ status: ownership_transfer_status.cancelled });
      await expect(
        prisma.organization_invitation.count({
          where: { mail: u.mail, revoked_at: null },
        }),
      ).resolves.toBe(0);

      // Adresse libérée : un nouveau compte peut l'utiliser ; une seconde suppression → 404
      const again = await prisma.user.create({
        data: { mail: u.mail, password: 'x', role: user_role.volunteer },
      });
      createdUsers.push(again.id);
      expect((await errorOf(deletion.deleteAccount(u.id))).status).toBe(404);
      expect(mail.send).toHaveBeenCalledWith(
        u.mail,
        expect.objectContaining({ type: 'account_deleted' }),
      );
    });
  });

  describe('catalogue de compétences', () => {
    it('saisie libre : rattachée au profil, pending, jamais suggérée ; variantes réutilisées', async () => {
      const a = await createUser('skill-a');
      const b = await createUser('skill-b');
      const name = `Premiers-Secours ${SUFFIX}`;
      await expect(
        profils.replaceMySkills(a.id, [{ name, level: 2 }]),
      ).resolves.toEqual([
        { skill_name: name, level: 2, status: skill_status.pending },
      ]);
      await expect(skills.search(SUFFIX)).resolves.toEqual([]);

      // Variante (casse, accents, ponctuation) : même compétence du catalogue
      await profils.replaceMySkills(b.id, [
        { name: `prémiers secours ${SUFFIX}`, level: 4 },
      ]);
      await expect(profils.findMySkills(b.id)).resolves.toEqual([
        { skill_name: name, level: 4, status: skill_status.pending },
      ]);
      await expect(
        prisma.skill.count({
          where: {
            name: { contains: 'ecours' },
            AND: { name: { contains: SUFFIX } },
          },
        }),
      ).resolves.toBe(1);

      const pending = await skills.adminList(skill_status.pending);
      expect(pending).toEqual(
        expect.arrayContaining([expect.objectContaining({ name, usage: 2 })]),
      );
      await skills.setStatus(name, skill_status.approved);
      await expect(skills.search(SUFFIX)).resolves.toEqual([name]);
      await skills.setStatus(name, skill_status.rejected);
      await expect(skills.search(SUFFIX)).resolves.toEqual([]);
      // Refus : la compétence reste sur les profils qui l'utilisent
      await expect(
        prisma.user_skill.count({ where: { skill_name: name } }),
      ).resolves.toBe(2);
    });

    it('fusion d’une variante : profils rattachés à la cible, niveau maximal conservé', async () => {
      const a = await createUser('fusion-a');
      const target = `Cuisine collective ${SUFFIX}`;
      const variant = `Cuisine en groupe ${SUFFIX}`;
      await skills.createApproved(target);
      expect(
        (await errorOf(skills.createApproved(`cuisine-collective ${SUFFIX}`)))
          .status,
      ).toBe(409);
      await profils.replaceMySkills(a.id, [
        { name: target, level: 2 },
        { name: variant, level: 5 },
      ]);
      await expect(skills.merge(variant, target)).resolves.toEqual({
        merged: variant,
        into: target,
      });
      await expect(profils.findMySkills(a.id)).resolves.toEqual([
        { skill_name: target, level: 5, status: skill_status.approved },
      ]);
      await expect(
        prisma.skill.count({ where: { name: variant } }),
      ).resolves.toBe(0);
    });
  });
});
