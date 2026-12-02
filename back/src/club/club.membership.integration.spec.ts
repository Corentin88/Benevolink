/**
 * Jalon 2a — droits et transactions des associations, sur la base benevolink_test.
 * Vrais ClubService / ResourceAccessService / Prisma ; dépendances annexes simulées.
 */
import { Test } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import { organization_status, user_role } from 'prisma/generated/prisma/enums';
import { ClubService } from './club.service';
import { ClubMembershipService } from './club-membership.service';
import { AddressService } from '../address/address.service';
import { DomainService } from '../domain/domain.service';
import { UserService } from '../user/user.service';
import { ClubNotificationService } from './club-notification.service';
import { MailService } from 'src/mail/mail.service';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';

const SUFFIX = `${Date.now()}`;
const mailOf = (name: string) => `${name}.2a.${SUFFIX}@test.fr`;

describe('Associations — gestionnaires, invitations, transferts, statuts (intégration)', () => {
  let prisma: PrismaService;
  let clubs: ClubService;
  let membership: ClubMembershipService;
  let access: ResourceAccessService;

  const users: Record<
    'owner' | 'manager' | 'outsider' | 'invitee' | 'admin',
    AuthUser
  > = {} as never;
  let addressId: number;

  /** Supprime les données de ce fichier (y compris celles d'une exécution interrompue). */
  const purgeTestData = async () => {
    const testUsers = await prisma.user.findMany({
      where: {
        mail: { contains: '.2a.' },
        AND: { mail: { endsWith: '@test.fr' } },
      },
      select: { id: true },
    });
    const ids = testUsers.map((u) => u.id);
    const orgs = await prisma.organization.findMany({
      where: { user_id: { in: ids } },
      select: { id: true, address_id: true },
    });
    const orgIdList = orgs.map((o) => o.id);
    await prisma.event.deleteMany({
      where: { organization_id: { in: orgIdList } },
    });
    await prisma.domain_organization.deleteMany({
      where: { organization_id: { in: orgIdList } },
    });
    await prisma.media_association.deleteMany({
      where: { organization_id: { in: orgIdList } },
    });
    // Cascade : gestionnaires, invitations, transferts
    await prisma.organization.deleteMany({ where: { id: { in: orgIdList } } });
    await prisma.address.deleteMany({
      where: { id: { in: [...new Set(orgs.map((o) => o.address_id))] } },
    });
    await prisma.profil.deleteMany({ where: { user_id: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  };

  const createOrg = async (ownerId: number, name: string) => {
    const org = await prisma.organization.create({
      data: {
        name,
        description: 'Association de test 2a',
        user_id: ownerId,
        address_id: addressId,
      },
    });
    return org.id;
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        ClubService,
        ClubMembershipService,
        ResourceAccessService,
        PrismaService,
        { provide: AddressService, useValue: {} },
        { provide: DomainService, useValue: {} },
        { provide: UserService, useValue: {} },
        // E-mails simulés : aucun envoi (jalon 2b)
        ClubNotificationService,
        {
          provide: MailService,
          useValue: {
            send: jest.fn().mockResolvedValue(true),
            appLink: (path: string) => `http://app.test${path}`,
          },
        },
      ],
    }).compile();
    prisma = moduleRef.get(PrismaService);
    clubs = moduleRef.get(ClubService);
    membership = moduleRef.get(ClubMembershipService);
    access = moduleRef.get(ResourceAccessService);
    await purgeTestData();

    const roles = {
      owner: user_role.volunteer,
      manager: user_role.volunteer,
      outsider: user_role.volunteer,
      invitee: user_role.volunteer,
      admin: user_role.admin,
    } as const;
    for (const [name, role] of Object.entries(roles)) {
      const u = await prisma.user.create({
        data: {
          // e-mail de l'invité en casse mixte : la comparaison doit être insensible à la casse
          mail:
            name === 'invitee' ? mailOf('Invitee').toUpperCase() : mailOf(name),
          password: 'x',
          role,
          // Adresses vérifiées : l'acceptation d'invitation l'exige (jalon 2b)
          email_verified_at: new Date(),
          profil: { create: { first_name: name, last_name: 'Test' } },
        },
      });
      users[name] = { userId: u.id, role };
    }
    const address = await prisma.address.create({
      data: { city: 'Nancy', postal_code: '54000', country: 'France' },
    });
    addressId = address.id;
  });

  afterAll(async () => {
    try {
      await purgeTestData();
    } finally {
      await prisma.$disconnect();
    }
  });

  describe('invitations et droits du gestionnaire', () => {
    let orgId: number;
    let invitationId: number;

    beforeAll(async () => {
      orgId = await createOrg(users.owner.userId, `Asso invitations ${SUFFIX}`);
      await prisma.organization_manager.create({
        data: { organization_id: orgId, user_id: users.manager.userId },
      });
    });

    it('le propriétaire invite (e-mail normalisé, expiration à 7 jours)', async () => {
      const inv = await membership.createInvitation(
        orgId,
        ` ${mailOf('invitee')} `,
        users.owner,
      );
      invitationId = inv.id;
      expect(inv.mail).toBe(mailOf('invitee').toLowerCase());
      const days = (inv.expires_at.getTime() - Date.now()) / 86_400_000;
      expect(days).toBeGreaterThan(6.9);
      expect(days).toBeLessThanOrEqual(7);
    });

    it('409 si une invitation est déjà en attente pour ce mail', async () => {
      await expect(
        membership.createInvitation(orgId, mailOf('invitee'), users.owner),
      ).rejects.toThrow(ConflictException);
    });

    it('409 si la personne invitée est déjà membre', async () => {
      await expect(
        membership.createInvitation(orgId, mailOf('manager'), users.owner),
      ).rejects.toThrow(ConflictException);
    });

    it('un gestionnaire ne peut ni inviter, ni lister les invitations, ni archiver, ni transférer (403)', async () => {
      await expect(
        membership.createInvitation(orgId, mailOf('other'), users.manager),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        membership.listInvitations(orgId, users.manager),
      ).rejects.toThrow(ForbiddenException);
      await expect(clubs.archive(orgId, users.manager)).rejects.toThrow(
        ForbiddenException,
      );
      await expect(
        membership.requestTransfer(orgId, users.outsider.userId, users.manager),
      ).rejects.toThrow(ForbiddenException);
    });

    it('un gestionnaire (volunteer) peut modifier l’association', async () => {
      const updated = await clubs.update(
        orgId,
        { name: `Asso renommée ${SUFFIX}` } as never,
        users.manager,
      );
      expect(updated.name).toBe(`Asso renommée ${SUFFIX}`);
    });

    it('un non-membre est refusé (403) en modification et sur la liste des membres', async () => {
      await expect(
        clubs.update(orgId, { name: 'x' } as never, users.outsider),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        membership.getManagers(orgId, users.outsider),
      ).rejects.toThrow(ForbiddenException);
    });

    it('mail des membres visible du seul propriétaire', async () => {
      const asOwner = await membership.getManagers(orgId, users.owner);
      const asManager = await membership.getManagers(orgId, users.manager);
      expect(asOwner.map((m) => m.role)).toEqual(['owner', 'manager']);
      expect(asOwner[1].mail).toBe(mailOf('manager'));
      expect(asManager.every((m) => m.mail === undefined)).toBe(true);
    });

    it('le destinataire voit son invitation (mail insensible à la casse)', async () => {
      const mine = await membership.myInvitations(users.invitee);
      expect(mine.map((i) => i.id)).toContain(invitationId);
      expect(mine.find((i) => i.id === invitationId)?.organization.id).toBe(
        orgId,
      );
    });

    it('403 si le mail du compte connecté diffère', async () => {
      await expect(
        membership.acceptInvitation(invitationId, users.outsider),
      ).rejects.toThrow(ForbiddenException);
    });

    it('acceptation concurrente : une seule réussit, la suivante → 409', async () => {
      const results = await Promise.allSettled([
        membership.acceptInvitation(invitationId, users.invitee),
        membership.acceptInvitation(invitationId, users.invitee),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      await expect(
        membership.acceptInvitation(invitationId, users.invitee),
      ).rejects.toThrow(ConflictException);
      const rows = await prisma.organization_manager.count({
        where: { organization_id: orgId, user_id: users.invitee.userId },
      });
      expect(rows).toBe(1);
      expect(
        await access.getOrganizationRole(orgId, users.invitee.userId),
      ).toBe('manager');
    });

    it('invitation expirée → 410', async () => {
      const expired = await prisma.organization_invitation.create({
        data: {
          organization_id: orgId,
          mail: mailOf('outsider'),
          invited_by_id: users.owner.userId,
          expires_at: new Date(Date.now() - 1000),
        },
      });
      await expect(
        membership.acceptInvitation(expired.id, users.outsider),
      ).rejects.toThrow(GoneException);
    });

    it('révocation par le propriétaire puis 409 à l’acceptation', async () => {
      const inv = await membership.createInvitation(
        orgId,
        mailOf('outsider'),
        users.owner,
      );
      await membership.revokeInvitation(orgId, inv.id, users.owner);
      await expect(
        membership.acceptInvitation(inv.id, users.outsider),
      ).rejects.toThrow(ConflictException);
    });

    it('un gestionnaire peut quitter, mais pas retirer un autre gestionnaire', async () => {
      await expect(
        membership.removeManager(orgId, users.manager.userId, users.invitee),
      ).rejects.toThrow(ForbiddenException);
      await membership.removeManager(
        orgId,
        users.invitee.userId,
        users.invitee,
      );
      expect(
        await access.getOrganizationRole(orgId, users.invitee.userId),
      ).toBeNull();
    });
  });

  describe('transfert de propriété', () => {
    let orgId: number;
    let transferId: number;

    beforeAll(async () => {
      orgId = await createOrg(users.owner.userId, `Asso transfert ${SUFFIX}`);
      await prisma.organization_manager.create({
        data: { organization_id: orgId, user_id: users.manager.userId },
      });
    });

    it('400 vers un non-gestionnaire', async () => {
      await expect(
        membership.requestTransfer(orgId, users.outsider.userId, users.owner),
      ).rejects.toThrow(BadRequestException);
    });

    it('demande vers un gestionnaire puis 409 si une demande est en attente', async () => {
      const t = await membership.requestTransfer(
        orgId,
        users.manager.userId,
        users.owner,
      );
      transferId = t.id;
      expect(t.status).toBe('pending');
      await expect(
        membership.requestTransfer(orgId, users.manager.userId, users.owner),
      ).rejects.toThrow(ConflictException);
    });

    it('seul le destinataire peut accepter (403)', async () => {
      await expect(
        membership.acceptTransfer(transferId, users.outsider),
      ).rejects.toThrow(ForbiddenException);
      const mine = await membership.myTransfers(users.manager);
      expect(mine.map((t) => t.id)).toContain(transferId);
    });

    it('acceptation : un seul propriétaire, l’ancien devient gestionnaire', async () => {
      await membership.acceptTransfer(transferId, users.manager);
      const org = await prisma.organization.findUniqueOrThrow({
        where: { id: orgId },
        select: {
          user_id: true,
          organization_manager: { select: { user_id: true } },
        },
      });
      expect(org.user_id).toBe(users.manager.userId);
      expect(org.organization_manager.map((m) => m.user_id)).toEqual([
        users.owner.userId,
      ]);
      const transfer =
        await prisma.organization_ownership_transfer.findUniqueOrThrow({
          where: { id: transferId },
        });
      expect(transfer.status).toBe('accepted');
      expect(transfer.decided_at).not.toBeNull();
      // Une seconde acceptation est refusée
      await expect(
        membership.acceptTransfer(transferId, users.manager),
      ).rejects.toThrow(ConflictException);
    });

    it('les rôles sont recalculés dans « mes associations »', async () => {
      const ownerView = await clubs.findMine(users.owner.userId);
      const managerView = await clubs.findMine(users.manager.userId);
      expect(ownerView.find((c) => c.id === orgId)?.myRole).toBe('manager');
      expect(managerView.find((c) => c.id === orgId)?.myRole).toBe('owner');
    });

    it('annulation par le propriétaire', async () => {
      await membership.requestTransfer(
        orgId,
        users.owner.userId,
        users.manager,
      );
      await membership.cancelTransfer(orgId, users.manager);
      await expect(
        membership.cancelTransfer(orgId, users.manager),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('archivage, suspension, visibilité', () => {
    let orgId: number;

    beforeAll(async () => {
      orgId = await createOrg(users.owner.userId, `Asso statut ${SUFFIX}`);
    });

    it('archivage bloqué (409) par un événement publié à venir, avec la liste', async () => {
      const event = await prisma.event.create({
        data: {
          name: 'Tournoi à venir',
          start: new Date(Date.now() + 7 * 86_400_000),
          end: new Date(Date.now() + 8 * 86_400_000),
          status: 'published',
          organization_id: orgId,
          address_id: addressId,
        },
      });
      try {
        await clubs.archive(orgId, users.owner);
        throw new Error('archivage non bloqué');
      } catch (e) {
        expect(e).toBeInstanceOf(ConflictException);
        const body = (e as ConflictException).getResponse() as {
          events: { id: number }[];
        };
        expect(body.events.map((ev) => ev.id)).toEqual([event.id]);
      }
      await prisma.event.update({
        where: { id: event.id },
        data: { status: 'draft' },
      });
    });

    it('archivage puis réactivation par le propriétaire', async () => {
      const archived = await clubs.archive(orgId, users.owner);
      expect(archived.status).toBe(organization_status.archived);
      expect(archived.archived_at).not.toBeNull();
      await expect(clubs.findPublic(orgId, undefined)).rejects.toThrow(
        NotFoundException,
      );
      const active = await clubs.reactivate(orgId, users.owner);
      expect(active.status).toBe(organization_status.active);
    });

    it('association suspendue : GET public 404, création d’événement 409, réactivation 403, modification 403', async () => {
      await clubs.suspend(orgId, 'Contenu signalé à vérifier');
      await expect(clubs.findPublic(orgId, undefined)).rejects.toThrow(
        NotFoundException,
      );
      await expect(clubs.findPublic(orgId, users.outsider)).rejects.toThrow(
        NotFoundException,
      );
      const asOwner = await clubs.findPublic(orgId, users.owner);
      expect(asOwner.myRole).toBe('owner');
      await expect(clubs.findPublic(orgId, users.admin)).resolves.toBeDefined();

      // Garde appelée par EventService.create avant toute écriture
      await expect(access.assertOrganizationActive(orgId)).rejects.toThrow(
        ConflictException,
      );
      await expect(clubs.reactivate(orgId, users.owner)).rejects.toThrow(
        ForbiddenException,
      );
      await expect(clubs.archive(orgId, users.owner)).rejects.toThrow(
        ForbiddenException,
      );
      await expect(
        clubs.update(orgId, { name: 'x' } as never, users.owner),
      ).rejects.toThrow(ForbiddenException);
    });

    it('levée de suspension par un admin → active', async () => {
      const state = await clubs.unsuspend(orgId);
      expect(state.status).toBe(organization_status.active);
      expect(state.suspension_reason).toBeNull();
      await expect(clubs.unsuspend(orgId)).rejects.toThrow(ConflictException);
    });

    it('vérification par un admin', async () => {
      const verified = await clubs.setVerification(orgId, true);
      expect(verified.verification).toBe('verified');
      const list = await clubs.findAll({ verification: 'verified' });
      expect(list.map((c) => c.id)).toContain(orgId);
    });
  });

  describe('fiche publique — données internes', () => {
    let orgId: number;

    beforeAll(async () => {
      orgId = await createOrg(users.owner.userId, `Asso fiche ${SUFFIX}`);
      await prisma.organization_manager.create({
        data: { organization_id: orgId, user_id: users.manager.userId },
      });
      await membership.requestTransfer(
        orgId,
        users.manager.userId,
        users.owner,
      );
      // Motif résiduel en base : ne doit jamais fuiter vers le public
      await prisma.organization.update({
        where: { id: orgId },
        data: { suspension_reason: 'Motif interne confidentiel' },
      });
    });

    it('visiteur anonyme et utilisateur extérieur : ni suspension_reason ni pendingTransfer', async () => {
      for (const viewer of [undefined, users.outsider]) {
        const club = await clubs.findPublic(orgId, viewer);
        expect(club.myRole).toBeNull();
        expect(club).not.toHaveProperty('suspension_reason');
        expect(club).not.toHaveProperty('pendingTransfer');
        expect(JSON.stringify(club)).not.toContain('confidentiel');
      }
    });

    it('gestionnaire : voit suspension_reason mais pas pendingTransfer', async () => {
      const club = await clubs.findPublic(orgId, users.manager);
      expect(club.myRole).toBe('manager');
      expect(club.suspension_reason).toBe('Motif interne confidentiel');
      expect(club).not.toHaveProperty('pendingTransfer');
    });

    it('propriétaire et admin : voient pendingTransfer', async () => {
      for (const viewer of [users.owner, users.admin]) {
        const club = await clubs.findPublic(orgId, viewer);
        expect(club.pendingTransfer).toEqual(
          expect.objectContaining({ to_user_id: users.manager.userId }),
        );
      }
    });
  });

  describe('notifications internes (lot 5c)', () => {
    let orgId: number;
    const notes = (user: AuthUser) =>
      prisma.notification.findMany({
        where: { user_id: user.userId, resource_type: 'organization' },
        include: { email: true },
        orderBy: { id: 'asc' },
      });
    const clear = () =>
      prisma.notification.deleteMany({
        where: { user_id: { in: Object.values(users).map((u) => u.userId) } },
      });

    beforeAll(async () => {
      orgId = await createOrg(users.owner.userId, `Asso notif ${SUFFIX}`);
    });
    beforeEach(clear);
    afterAll(clear);

    it('invitation : invité notifié (compte existant), réponse notifiée au propriétaire, sans e-mail en double', async () => {
      const inv = await membership.createInvitation(
        orgId,
        mailOf('outsider'),
        users.owner,
      );
      const [received] = await notes(users.outsider);
      expect(received).toMatchObject({
        kind: 'organization_invitation',
        link: '/invitations',
        resource_id: orgId,
      });
      expect(received.email).toBeNull(); // e-mail direct d'invitation inchangé
      expect(await notes(users.owner)).toHaveLength(0); // auteur exclu

      await membership.declineInvitation(inv.id, users.outsider);
      const [answer] = await notes(users.owner);
      expect(answer).toMatchObject({
        kind: 'organization_invitation_answered',
        title: 'Invitation déclinée',
        link: `/club/${orgId}/gestion`,
      });
      expect(answer.body).not.toContain('outsider'); // aucune identité de tiers
      expect(answer.email).toBeNull();
      await expect(
        membership.declineInvitation(inv.id, users.outsider),
      ).rejects.toThrow(ConflictException);
      expect(await notes(users.owner)).toHaveLength(1);

      // Adresse sans compte : e-mail seul, aucune notification
      const count = await prisma.notification.count();
      await membership.createInvitation(orgId, mailOf('nobody'), users.owner);
      expect(await prisma.notification.count()).toBe(count);
    });

    it('transfert : destinataire puis auteur notifiés', async () => {
      await prisma.organization_manager.create({
        data: { organization_id: orgId, user_id: users.manager.userId },
      });
      const t = await membership.requestTransfer(
        orgId,
        users.manager.userId,
        users.owner,
      );
      const [req] = await notes(users.manager);
      expect(req).toMatchObject({
        kind: 'organization_transfer_requested',
        link: '/invitations',
      });
      await membership.declineTransfer(t.id, users.manager);
      const [answer] = await notes(users.owner);
      expect(answer).toMatchObject({
        kind: 'organization_transfer_answered',
        title: 'Transfert de propriété décliné',
      });
      expect(answer.email).toBeNull();
    });

    it('suspension, levée, vérification : équipe notifiée ; vérification inchangée = rien', async () => {
      await clubs.suspend(orgId, 'Motif confidentiel');
      for (const member of [users.owner, users.manager]) {
        const [n] = await notes(member);
        expect(n).toMatchObject({
          kind: 'organization_status_changed',
          title: 'Association suspendue',
        });
        expect(n.body).not.toContain('Motif confidentiel');
        expect(n.email).toBeNull(); // e-mail direct au propriétaire
      }
      await clubs.unsuspend(orgId);
      expect((await notes(users.manager)).map((n) => n.title)).toEqual([
        'Association suspendue',
        'Suspension levée',
      ]);

      await clear();
      await clubs.setVerification(orgId, true);
      await clubs.setVerification(orgId, true);
      const verified = await notes(users.owner);
      expect(verified).toHaveLength(1);
      expect(verified[0].kind).toBe('organization_verification_changed');
      // Pas d'e-mail direct pour la vérification : information facultative via l'outbox
      expect(verified[0].email?.status).toBe('pending');
      await prisma.email_outbox.updateMany({
        where: { notification_id: verified[0].id },
        data: { status: 'expired' },
      });
    });
  });
});
