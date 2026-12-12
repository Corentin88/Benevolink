/**
 * Jalon 2b — jetons (vérification d'e-mail, réinitialisation), e-mails transactionnels et
 * exigence d'adresse vérifiée, sur la base benevolink_test.
 * Vrais AccountSecurityService / SessionService / ClubService / ResourceAccessService / Prisma ;
 * MailService simulé : aucun e-mail n'est jamais envoyé.
 */
import { Test } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import * as argon2 from 'argon2';
import { PrismaService } from 'prisma/prisma.service';
import { user_role, user_token_type } from 'prisma/generated/prisma/enums';
import {
  AccountSecurityService,
  hashToken,
} from './account-security/account-security.service';
import { SessionService, credentialVersion } from './session.service';
import { ClubService } from 'src/club/club.service';
import { ClubMembershipService } from 'src/club/club-membership.service';
import { ClubNotificationService } from 'src/club/club-notification.service';
import {
  AuthUser,
  ResourceAccessService,
} from './access/resource-access.service';
import { MailService } from 'src/mail/mail.service';
import type { RenderedMail } from 'src/mail/templates';
import { AddressService } from 'src/address/address.service';
import { DomainService } from 'src/domain/domain.service';
import { UserService } from 'src/user/user.service';

const SUFFIX = `${Date.now()}`;
const mailOf = (name: string) => `${name}.2b.${SUFFIX}@test.fr`;

/** Attend qu'une condition soit remplie (envois non bloquants). */
const waitFor = async (condition: () => boolean, timeoutMs = 3000) => {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) throw new Error('Délai dépassé');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};

const errorBody = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return {
      error,
      status: (error as HttpException).getStatus?.(),
      body: (error as HttpException).getResponse?.() as Record<string, unknown>,
    };
  }
  throw new Error('Une erreur était attendue');
};

describe('Sécurité du compte et e-mails (intégration)', () => {
  let prisma: PrismaService;
  let security: AccountSecurityService;
  let sessions: SessionService;
  let clubs: ClubService;
  let membership: ClubMembershipService;
  let addressId: number;

  const mail = {
    send: jest.fn<Promise<boolean>, [string, RenderedMail]>(),
    appLink: jest.fn(
      (path: string, query?: Record<string, string>) =>
        `http://app.test${path}${query?.token ? `?token=${query.token}` : ''}`,
    ),
  };

  const sentTo = (to: string, type: RenderedMail['type']) =>
    mail.send.mock.calls.filter(
      ([recipient, rendered]) => recipient === to && rendered.type === type,
    );

  /** Jeton extrait du dernier e-mail de ce type envoyé à cette adresse. */
  const tokenSentTo = async (to: string, type: RenderedMail['type']) => {
    await waitFor(() => sentTo(to, type).length > 0);
    const calls = sentTo(to, type);
    const match = /token=([A-Za-z0-9_-]+)/.exec(
      calls[calls.length - 1][1].text,
    );
    if (!match) throw new Error('Jeton absent');
    return match[1];
  };

  const createUser = async (
    name: string,
    verified: boolean,
    role: user_role = user_role.volunteer,
  ) => {
    const u = await prisma.user.create({
      data: {
        mail: mailOf(name),
        password: await argon2.hash('ancien-mdp'),
        role,
        refreshToken: 'hash-refresh',
        email_verified_at: verified ? new Date() : null,
        profil: { create: { first_name: name, last_name: 'Test' } },
      },
    });
    return {
      userId: u.id,
      role,
      mail: u.mail,
    } as AuthUser & { mail: string };
  };

  /** Jeton inséré directement (expiration / date de création maîtrisées). */
  const insertToken = async (
    userId: number,
    type: user_token_type,
    { expiresInMs = 60_000, createdAgoMs = 0 } = {},
  ) => {
    const raw = randomBytes(32).toString('base64url');
    await prisma.user_token.create({
      data: {
        user_id: userId,
        type,
        token_hash: hashToken(raw),
        expires_at: new Date(Date.now() + expiresInMs),
        created_at: new Date(Date.now() - createdAgoMs),
      },
    });
    return raw;
  };

  const purgeTestData = async () => {
    const testUsers = await prisma.user.findMany({
      where: {
        mail: { contains: '.2b.' },
        AND: { mail: { endsWith: '@test.fr' } },
      },
      select: { id: true },
    });
    const ids = testUsers.map((u) => u.id);
    const orgs = await prisma.organization.findMany({
      where: { user_id: { in: ids } },
      select: { id: true },
    });
    const orgIds = orgs.map((o) => o.id);
    await prisma.domain_organization.deleteMany({
      where: { organization_id: { in: orgIds } },
    });
    await prisma.media_association.deleteMany({
      where: { organization_id: { in: orgIds } },
    });
    await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
    await prisma.profil.deleteMany({ where: { user_id: { in: ids } } });
    // Cascade : jetons, gestionnaires, invitations, transferts
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        PrismaService,
        AccountSecurityService,
        SessionService,
        ClubService,
        ClubMembershipService,
        ClubNotificationService,
        ResourceAccessService,
        { provide: MailService, useValue: mail },
        { provide: AddressService, useValue: {} },
        { provide: DomainService, useValue: {} },
        { provide: UserService, useValue: {} },
      ],
    }).compile();
    prisma = moduleRef.get(PrismaService);
    security = moduleRef.get(AccountSecurityService);
    sessions = moduleRef.get(SessionService);
    clubs = moduleRef.get(ClubService);
    membership = moduleRef.get(ClubMembershipService);
    await purgeTestData();
    const address = await prisma.address.create({
      data: { city: 'Metz', postal_code: '57000', country: 'France' },
    });
    addressId = address.id;
  });

  afterAll(async () => {
    try {
      await purgeTestData();
      await prisma.address.deleteMany({ where: { id: addressId } });
    } finally {
      await prisma.$disconnect();
    }
  });

  beforeEach(() => {
    mail.send.mockReset();
    mail.send.mockResolvedValue(true);
  });

  describe('vérification de l’adresse e-mail', () => {
    it('jeton valide → compte vérifié ; réutilisation → 400', async () => {
      const u = await createUser('verif', false);
      await security.issueEmailVerification(u.userId);
      const token = await tokenSentTo(u.mail, 'email_verification');

      // Seule l'empreinte est stockée
      const stored = await prisma.user_token.findMany({
        where: { user_id: u.userId },
      });
      expect(stored).toHaveLength(1);
      expect(stored[0].token_hash).toBe(hashToken(token));
      expect(stored[0].token_hash).not.toContain(token);

      await expect(security.verifyEmail(token)).resolves.toEqual({
        verified: true,
      });
      const after = await prisma.user.findUniqueOrThrow({
        where: { id: u.userId },
      });
      expect(after.email_verified_at).toBeInstanceOf(Date);
      await expect(
        sessions.isActive({
          userId: u.userId,
          role: u.role,
          sv: credentialVersion(after.password),
        }),
      ).resolves.toEqual({ emailVerified: true });

      await expect(security.verifyEmail(token)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('jeton expiré, inexistant ou de réinitialisation → 400 générique', async () => {
      const u = await createUser('expire', false);
      const expired = await insertToken(
        u.userId,
        user_token_type.email_verification,
        { expiresInMs: -1000 },
      );
      const reset = await insertToken(u.userId, user_token_type.password_reset);
      for (const token of [expired, reset, 'inexistant']) {
        const { body } = await errorBody(security.verifyEmail(token));
        expect(body.message).toBe('Lien invalide ou expiré.');
      }
      // Les tentatives n'ont rien vérifié ni consommé
      const unchanged = await prisma.user.findUniqueOrThrow({
        where: { id: u.userId },
      });
      expect(unchanged.email_verified_at).toBeNull();
      await expect(
        security.resetPassword(reset, 'nouveau-mdp'),
      ).resolves.toEqual({ reset: true });
    });

    it('compte déjà vérifié avec un jeton valide → 200 idempotent', async () => {
      const u = await createUser('idem', true);
      const before = await prisma.user.findUniqueOrThrow({
        where: { id: u.userId },
      });
      const token = await insertToken(
        u.userId,
        user_token_type.email_verification,
      );
      await expect(security.verifyEmail(token)).resolves.toEqual({
        verified: true,
      });
      const after = await prisma.user.findUniqueOrThrow({
        where: { id: u.userId },
      });
      expect(after.email_verified_at).toEqual(before.email_verified_at);
    });

    it('double utilisation simultanée du même jeton → une seule réussite', async () => {
      const u = await createUser('concurrent', false);
      const token = await insertToken(
        u.userId,
        user_token_type.email_verification,
      );
      const results = await Promise.allSettled([
        security.verifyEmail(token),
        security.verifyEmail(token),
        security.verifyEmail(token),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    });

    it('renvoi : 429 sous 60 s, 409 EMAIL_ALREADY_VERIFIED une fois vérifié', async () => {
      const u = await createUser('renvoi', false);
      await expect(security.resendEmailVerification(u.userId)).resolves.toEqual(
        { sent: true },
      );
      const token = await tokenSentTo(u.mail, 'email_verification');

      const tooSoon = await errorBody(
        security.resendEmailVerification(u.userId),
      );
      expect(tooSoon.status).toBe(429);
      expect(tooSoon.body.message).toEqual(expect.any(String));
      expect(sentTo(u.mail, 'email_verification')).toHaveLength(1);

      await security.verifyEmail(token);
      const verified = await errorBody(
        security.resendEmailVerification(u.userId),
      );
      expect(verified.error).toBeInstanceOf(ConflictException);
      expect(verified.body.code).toBe('EMAIL_ALREADY_VERIFIED');
    });

    it('cooldown sérialisé : demandes simultanées → un seul jeton', async () => {
      const u = await createUser('renvoi-simultane', false);
      const results = await Promise.allSettled([
        security.resendEmailVerification(u.userId),
        security.resendEmailVerification(u.userId),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(
        await prisma.user_token.count({ where: { user_id: u.userId } }),
      ).toBe(1);
    });
  });

  describe('mot de passe oublié', () => {
    it('reset : mot de passe changé, sessions révoquées, autres jetons invalidés', async () => {
      const u = await createUser('reset', true);
      // Jeton antérieur (> 60 s) : invalidé par la nouvelle demande
      const previous = await insertToken(
        u.userId,
        user_token_type.password_reset,
        { createdAgoMs: 120_000 },
      );
      await security.requestPasswordReset(u.mail);
      const token = await tokenSentTo(u.mail, 'password_reset');

      // Cooldown 60 s : nouvelle demande silencieuse, aucun nouvel e-mail
      await security.requestPasswordReset(u.mail);
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(sentTo(u.mail, 'password_reset')).toHaveLength(1);

      await expect(
        security.resetPassword(previous, 'nouveau-mdp'),
      ).rejects.toThrow(BadRequestException);

      const before = await prisma.user.findUniqueOrThrow({
        where: { id: u.userId },
      });
      // Un autre jeton encore valide au moment du reset doit être invalidé
      const other = await insertToken(u.userId, user_token_type.password_reset);
      await expect(
        security.resetPassword(token, 'nouveau-mdp'),
      ).resolves.toEqual({ reset: true });

      const after = await prisma.user.findUniqueOrThrow({
        where: { id: u.userId },
      });
      await expect(argon2.verify(after.password, 'nouveau-mdp')).resolves.toBe(
        true,
      );
      expect(after.refreshToken).toBeNull();
      // Ancienne session (jeton d'accès / refresh) rejetée
      const oldVersion = credentialVersion(before.password);
      const newVersion = credentialVersion(after.password);
      expect(newVersion).not.toBe(oldVersion);
      await expect(
        sessions.isActive({ userId: u.userId, role: u.role, sv: oldVersion }),
      ).resolves.toBeNull();
      // Nouvelle connexion : un jeton d'accès émis avant le reset reste refusé
      await prisma.user.update({
        where: { id: u.userId },
        data: { refreshToken: randomBytes(16).toString('hex') },
      });
      await expect(
        sessions.isActive({ userId: u.userId, role: u.role, sv: oldVersion }),
      ).resolves.toBeNull();
      await expect(
        sessions.isActive({ userId: u.userId, role: u.role, sv: newVersion }),
      ).resolves.not.toBeNull();
      await prisma.user.update({
        where: { id: u.userId },
        data: { refreshToken: null },
      });

      await expect(security.resetPassword(token, 'autre-mdp')).rejects.toThrow(
        BadRequestException,
      );
      await expect(security.resetPassword(other, 'autre-mdp')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('jeton expiré ou de vérification → 400', async () => {
      const u = await createUser('reset-expire', false);
      const expired = await insertToken(
        u.userId,
        user_token_type.password_reset,
        { expiresInMs: -1000 },
      );
      const verification = await insertToken(
        u.userId,
        user_token_type.email_verification,
      );
      for (const token of [expired, verification]) {
        await expect(
          security.resetPassword(token, 'nouveau-mdp'),
        ).rejects.toThrow(BadRequestException);
      }
    });

    it('double utilisation simultanée → une seule réussite', async () => {
      const u = await createUser('reset-concurrent', true);
      const token = await insertToken(u.userId, user_token_type.password_reset);
      const results = await Promise.allSettled([
        security.resetPassword(token, 'premier-mdp'),
        security.resetPassword(token, 'second-mdp'),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    });

    it('reset réussi : adresse non vérifiée validée, liens de vérification caducs', async () => {
      const u = await createUser('reset-verifie', false);
      const verification = await insertToken(
        u.userId,
        user_token_type.email_verification,
      );
      const token = await insertToken(u.userId, user_token_type.password_reset);
      await expect(
        security.resetPassword(token, 'nouveau-mdp'),
      ).resolves.toEqual({ reset: true });

      const after = await prisma.user.findUniqueOrThrow({
        where: { id: u.userId },
      });
      expect(after.email_verified_at).toBeInstanceOf(Date);
      await expect(
        sessions.isActive({
          userId: u.userId,
          role: u.role,
          sv: credentialVersion(after.password),
        }),
      ).resolves.toBeNull(); // sessions révoquées
      await expect(security.verifyEmail(verification)).rejects.toThrow(
        BadRequestException,
      );
      expect(
        await prisma.user_token.count({
          where: { user_id: u.userId, used_at: null },
        }),
      ).toBe(0);
    });

    it('reset réussi sur un compte déjà vérifié : date de vérification conservée', async () => {
      const u = await createUser('reset-deja-verifie', true);
      const before = await prisma.user.findUniqueOrThrow({
        where: { id: u.userId },
      });
      const token = await insertToken(u.userId, user_token_type.password_reset);
      await security.resetPassword(token, 'nouveau-mdp');
      const after = await prisma.user.findUniqueOrThrow({
        where: { id: u.userId },
      });
      expect(after.email_verified_at).toEqual(before.email_verified_at);
    });

    it('reset refusé (jeton invalide) : adresse toujours non vérifiée', async () => {
      const u = await createUser('reset-refuse', false);
      const expired = await insertToken(
        u.userId,
        user_token_type.password_reset,
        { expiresInMs: -1000 },
      );
      await expect(
        security.resetPassword(expired, 'nouveau-mdp'),
      ).rejects.toThrow(BadRequestException);
      const after = await prisma.user.findUniqueOrThrow({
        where: { id: u.userId },
      });
      expect(after.email_verified_at).toBeNull();
    });

    it('changement d’adresse : un lien de réinitialisation envoyé à l’ancienne ne valide pas la nouvelle', async () => {
      const u = await createUser('reset-ancienne-adresse', true);
      const reset = await insertToken(u.userId, user_token_type.password_reset);
      const verification = await insertToken(
        u.userId,
        user_token_type.email_verification,
      );
      // Même séquence que UserService.updateCredentials
      await prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: u.userId },
          data: {
            mail: mailOf('reset-nouvelle-adresse'),
            email_verified_at: null,
          },
        });
        await security.invalidateMailTokens(tx, u.userId);
      });

      await expect(
        security.resetPassword(reset, 'nouveau-mdp'),
      ).rejects.toThrow(BadRequestException);
      await expect(security.verifyEmail(verification)).rejects.toThrow(
        BadRequestException,
      );
      const after = await prisma.user.findUniqueOrThrow({
        where: { id: u.userId },
      });
      expect(after.email_verified_at).toBeNull();
      await expect(argon2.verify(after.password, 'ancien-mdp')).resolves.toBe(
        true,
      );
    });

    it('adresse inconnue : aucun jeton, aucun e-mail, aucune erreur', async () => {
      await expect(
        security.requestPasswordReset(mailOf('inconnu')),
      ).resolves.toBeUndefined();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(mail.send).not.toHaveBeenCalled();
    });
  });

  describe('associations : adresse vérifiée requise et e-mails', () => {
    let owner: AuthUser & { mail: string };
    let orgId: number;

    beforeAll(async () => {
      owner = await createUser('owner', true, user_role.volunteer);
      const org = await prisma.organization.create({
        data: {
          name: `Asso <b>2b</b> ${SUFFIX}`,
          description: 'Association de test 2b',
          user_id: owner.userId,
          address_id: addressId,
        },
      });
      orgId = org.id;
    });

    it('création d’association refusée si l’adresse n’est pas vérifiée (403 EMAIL_NOT_VERIFIED)', async () => {
      const u = await createUser('createur', false, user_role.volunteer);
      const { error, body } = await errorBody(
        clubs.create(
          {
            name: 'Refusée',
            description: 'x',
            address: {
              street: 'Rue du Test',
              city: 'Metz',
              postal_code: '57000',
              country: 'France',
            },
          },
          u.userId,
        ),
      );
      expect(error).toBeInstanceOf(ForbiddenException);
      expect(body).toMatchObject({
        message: 'Vérifiez votre adresse e-mail pour effectuer cette action.',
        code: 'EMAIL_NOT_VERIFIED',
      });
    });

    it('invitation : e-mail à l’invité ; acceptation refusée tant que non vérifié, puis e-mail au propriétaire', async () => {
      const invitee = await createUser('invite', false);
      const invitation = await membership.createInvitation(
        orgId,
        invitee.mail,
        owner,
      );
      await waitFor(
        () => sentTo(invitee.mail, 'manager_invitation').length === 1,
      );
      expect(sentTo(invitee.mail, 'manager_invitation')[0][1].text).toContain(
        'http://app.test/invitations',
      );

      const refused = await errorBody(
        membership.acceptInvitation(invitation.id, invitee),
      );
      expect(refused.body.code).toBe('EMAIL_NOT_VERIFIED');
      const pending = await prisma.organization_invitation.findUniqueOrThrow({
        where: { id: invitation.id },
      });
      expect(pending.accepted_at).toBeNull();

      await prisma.user.update({
        where: { id: invitee.userId },
        data: { email_verified_at: new Date() },
      });
      await expect(
        membership.acceptInvitation(invitation.id, invitee),
      ).resolves.toMatchObject({ organizationId: orgId, role: 'manager' });
      await waitFor(
        () => sentTo(owner.mail, 'invitation_accepted').length === 1,
      );
    });

    it('invitation vers une adresse sans compte : invite à créer un compte', async () => {
      const unknown = mailOf('sans-compte');
      await membership.createInvitation(orgId, unknown, owner);
      await waitFor(() => sentTo(unknown, 'manager_invitation').length === 1);
      const [, rendered] = sentTo(unknown, 'manager_invitation')[0];
      expect(rendered.text).toContain('créez-en un avec cette adresse');
      // Nom d'association échappé dans le HTML
      expect(rendered.html).toContain('&lt;b&gt;2b&lt;/b&gt;');
    });

    it('refus d’invitation : e-mail au propriétaire', async () => {
      const u = await createUser('refus', true);
      const invitation = await membership.createInvitation(
        orgId,
        u.mail,
        owner,
      );
      await membership.declineInvitation(invitation.id, u);
      await waitFor(
        () => sentTo(owner.mail, 'invitation_declined').length === 1,
      );
    });

    it('un échec SMTP n’annule ni l’invitation ni le transfert', async () => {
      mail.send.mockRejectedValue(new Error('SMTP indisponible'));
      const target = await createUser('smtp-echec', true);
      const invitation = await membership.createInvitation(
        orgId,
        target.mail,
        owner,
      );
      await waitFor(() => mail.send.mock.calls.length > 0);
      expect(
        await prisma.organization_invitation.count({
          where: { id: invitation.id, accepted_at: null, revoked_at: null },
        }),
      ).toBe(1);

      await membership.acceptInvitation(invitation.id, target);
      const transfer = await membership.requestTransfer(
        orgId,
        target.userId,
        owner,
      );
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(
        await prisma.organization_ownership_transfer.findUniqueOrThrow({
          where: { id: transfer.id },
        }),
      ).toMatchObject({ status: 'pending' });
      // Nettoyage : le transfert reste en attente, on l'annule
      await membership.cancelTransfer(orgId, owner);
    });

    it('transfert : demande au destinataire, refus à l’ancien propriétaire', async () => {
      const manager = await createUser('gestionnaire', true);
      await prisma.organization_manager.create({
        data: { organization_id: orgId, user_id: manager.userId },
      });
      const transfer = await membership.requestTransfer(
        orgId,
        manager.userId,
        owner,
      );
      await waitFor(
        () => sentTo(manager.mail, 'transfer_requested').length === 1,
      );
      await membership.declineTransfer(transfer.id, manager);
      await waitFor(() => sentTo(owner.mail, 'transfer_declined').length === 1);
    });

    it('suspension (motif inclus) et levée : e-mails au propriétaire', async () => {
      await clubs.suspend(orgId, 'Motif <i>grave</i>');
      await waitFor(
        () => sentTo(owner.mail, 'organization_suspended').length === 1,
      );
      const [, rendered] = sentTo(owner.mail, 'organization_suspended')[0];
      expect(rendered.text).toContain('Motif <i>grave</i>');
      expect(rendered.html).toContain('Motif &lt;i&gt;grave&lt;/i&gt;');
      await clubs.unsuspend(orgId);
      await waitFor(
        () => sentTo(owner.mail, 'organization_unsuspended').length === 1,
      );
    });
  });
});
