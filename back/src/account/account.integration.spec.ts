/**
 * Jalon 2c — compte unique multi-activités, paramètres du compte et profil, sur benevolink_test.
 * Vrais AccountService / AccountSecurityService / ResourceAccessService / ProfilService / Prisma ;
 * MailService simulé (aucun envoi), AuthService réduit au hachage argon2 et à l'émission de jetons.
 */
import { Test } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  HttpException,
} from '@nestjs/common';
import * as argon2 from 'argon2';
import { PrismaService } from 'prisma/prisma.service';
import {
  skill_status,
  user_role,
  user_token_type,
} from 'prisma/generated/prisma/enums';
import { AccountService, WRONG_PASSWORD_MESSAGE } from './account.service';
import { AccountSecurityService } from 'src/auth/account-security/account-security.service';
import { ResourceAccessService } from 'src/auth/access/resource-access.service';
import { AuthService } from 'src/auth/auth.service';
import { MailService } from 'src/mail/mail.service';
import type { RenderedMail } from 'src/mail/templates';
import { ProfilService } from 'src/profil/profil.service';
import { AddressService } from 'src/address/address.service';
import { SkillService } from 'src/skill/skill.service';
import { AccountDeletionService } from './account-deletion.service';

const SUFFIX = `${Date.now()}`;
const mailOf = (name: string) => `${name}.2c.${SUFFIX}@test.fr`;

const waitFor = async (condition: () => boolean, timeoutMs = 3000) => {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) throw new Error('Délai dépassé');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};

const statusOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return (error as HttpException).getStatus?.();
  }
  throw new Error('Une erreur était attendue');
};

describe('Compte multi-activités et profil (intégration)', () => {
  let prisma: PrismaService;
  let account: AccountService;
  let security: AccountSecurityService;
  let access: ResourceAccessService;
  let profils: ProfilService;
  let addressId: number;
  const domainName = `Domaine 2c ${SUFFIX}`;

  const mail = {
    send: jest.fn<Promise<boolean>, [string, RenderedMail]>(),
    appLink: jest.fn(
      (path: string, query?: Record<string, string>) =>
        `http://app.test${path}${query?.token ? `?token=${query.token}` : ''}`,
    ),
  };
  const authService = {
    hash: (value: string) => argon2.hash(value),
    compare: (hash: string, value: string) => argon2.verify(hash, value),
    _createUserTokens: jest.fn(async (payload: { userId: number }) => {
      await prisma.user.update({
        where: { id: payload.userId },
        data: { refreshToken: 'hash-nouvelle-session' },
      });
      return { accessToken: 'access', refreshToken: 'refresh' };
    }),
  };

  const sentTo = (to: string, type: RenderedMail['type']) =>
    mail.send.mock.calls.filter(([r, m]) => r === to && m.type === type);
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
    role: user_role = user_role.volunteer,
  ) =>
    prisma.user.create({
      data: {
        mail: mailOf(name),
        password: await argon2.hash('ancien-mdp'),
        role,
        refreshToken: 'hash-ancienne-session',
        email_verified_at: new Date(),
        profil: { create: { first_name: name, last_name: 'Test' } },
      },
    });

  const createOrganization = (ownerId: number, name: string) =>
    prisma.organization.create({
      data: {
        name,
        description: 'Association de test 2c',
        user_id: ownerId,
        address_id: addressId,
      },
    });

  const purge = async () => {
    const users = await prisma.user.findMany({
      where: { mail: { contains: `.2c.${SUFFIX}` } },
      select: { id: true },
    });
    const ids = users.map((u) => u.id);
    const orgs = await prisma.organization.findMany({
      where: { user_id: { in: ids } },
      select: { id: true },
    });
    await prisma.organization.deleteMany({
      where: { id: { in: orgs.map((o) => o.id) } },
    });
    await prisma.user_skill.deleteMany({ where: { user_id: { in: ids } } });
    await prisma.profil.deleteMany({ where: { user_id: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await prisma.skill.deleteMany({ where: { name: { contains: SUFFIX } } });
    await prisma.domain.deleteMany({ where: { name: domainName } });
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        PrismaService,
        AccountService,
        AccountSecurityService,
        ResourceAccessService,
        ProfilService,
        SkillService,
        AccountDeletionService,
        { provide: AuthService, useValue: authService },
        { provide: MailService, useValue: mail },
        { provide: AddressService, useValue: {} },
      ],
    }).compile();
    prisma = moduleRef.get(PrismaService);
    account = moduleRef.get(AccountService);
    security = moduleRef.get(AccountSecurityService);
    access = moduleRef.get(ResourceAccessService);
    profils = moduleRef.get(ProfilService);
    const address = await prisma.address.create({
      data: { city: 'Nancy', postal_code: '54000', country: 'France' },
    });
    addressId = address.id;
    await prisma.domain.create({ data: { name: domainName } });
  });

  afterAll(async () => {
    try {
      await purge();
      await prisma.address.deleteMany({ where: { id: addressId } });
    } finally {
      await prisma.$disconnect();
    }
  });

  beforeEach(() => {
    mail.send.mockReset();
    mail.send.mockResolvedValue(true);
  });

  describe('activités cumulées (BL-IDENT-01)', () => {
    it('organisateur = propriétaire ou gestionnaire, quel que soit le rôle global', async () => {
      const owner = await createUser('proprio');
      const manager = await createUser('gestionnaire');
      const plain = await createUser('simple');
      const admin = await createUser('admin', user_role.admin);
      const org = await createOrganization(owner.id, `Asso 2c ${SUFFIX}`);
      await prisma.organization_manager.create({
        data: { organization_id: org.id, user_id: manager.id },
      });

      await expect(access.isOrganizer(owner.id)).resolves.toBe(true);
      await expect(access.isOrganizer(manager.id)).resolves.toBe(true);
      await expect(access.isOrganizer(plain.id)).resolves.toBe(false);
      // L'admin reste un rôle global distinct : pas d'activité organisateur sans association
      await expect(access.isOrganizer(admin.id)).resolves.toBe(false);

      // Le propriétaire et le gestionnaire gèrent l'association avec le rôle « volunteer »
      for (const u of [owner, manager]) {
        await expect(
          access.assertCanManageOrganization(org.id, {
            userId: u.id,
            role: user_role.volunteer,
          }),
        ).resolves.toBeDefined();
      }
      expect(
        await statusOf(
          access.assertCanManageOrganization(org.id, {
            userId: plain.id,
            role: user_role.volunteer,
          }),
        ),
      ).toBe(403);

      const overview = await account.overview(manager.id);
      expect(overview).toMatchObject({
        role: user_role.volunteer,
        isOrganizer: true,
        emailVerified: true,
        pendingMail: null,
      });
      expect(overview).not.toHaveProperty('password');
    });
  });

  describe('changement d’adresse avec confirmation (BL-IDENT-05)', () => {
    it('l’adresse actuelle reste active jusqu’à confirmation par la nouvelle', async () => {
      const u = await createUser('change');
      const newMail = mailOf('change-nouvelle');

      expect(
        await statusOf(account.requestEmailChange(u.id, newMail, 'faux')),
      ).toBe(400);

      await expect(
        account.requestEmailChange(u.id, newMail, 'ancien-mdp'),
      ).resolves.toEqual({ pendingMail: newMail });
      const token = await tokenSentTo(newMail, 'email_change');
      await waitFor(() => sentTo(u.mail, 'email_change_notice').length === 1);

      const before = await prisma.user.findUniqueOrThrow({
        where: { id: u.id },
      });
      expect(before.mail).toBe(u.mail);
      await expect(account.overview(u.id)).resolves.toMatchObject({
        mail: u.mail,
        pendingMail: newMail,
      });
      // Cooldown 60 s
      expect(
        await statusOf(account.requestEmailChange(u.id, newMail, 'ancien-mdp')),
      ).toBe(429);
      // Un jeton de changement n'est pas un jeton de vérification
      await expect(security.verifyEmail(token)).rejects.toThrow(
        BadRequestException,
      );

      await expect(security.confirmEmailChange(token)).resolves.toEqual({
        mail: newMail,
      });
      const after = await prisma.user.findUniqueOrThrow({
        where: { id: u.id },
      });
      expect(after.mail).toBe(newMail);
      expect(after.email_verified_at).toBeInstanceOf(Date);
      expect(after.refreshToken).toBe('hash-ancienne-session'); // session conservée
      await expect(security.confirmEmailChange(token)).rejects.toThrow(
        BadRequestException,
      );
      expect(
        await prisma.user_token.count({
          where: { user_id: u.id, used_at: null },
        }),
      ).toBe(0);
    });

    it('adresse déjà prise → 409 ; adresse identique → 400 ; annulation', async () => {
      const u = await createUser('change-conflit');
      const other = await createUser('change-autre');
      await expect(
        account.requestEmailChange(u.id, other.mail, 'ancien-mdp'),
      ).rejects.toThrow(ConflictException);
      expect(
        await statusOf(
          account.requestEmailChange(u.id, u.mail.toUpperCase(), 'ancien-mdp'),
        ),
      ).toBe(400);

      const target = mailOf('change-annule');
      await account.requestEmailChange(u.id, target, 'ancien-mdp');
      const token = await tokenSentTo(target, 'email_change');
      await expect(security.cancelEmailChange(u.id)).resolves.toEqual({
        cancelled: true,
      });
      await expect(account.overview(u.id)).resolves.toMatchObject({
        pendingMail: null,
      });
      await expect(security.confirmEmailChange(token)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('adresse prise entre la demande et la confirmation → 409, rien n’est modifié', async () => {
      const u = await createUser('change-course');
      const target = mailOf('change-course-cible');
      await account.requestEmailChange(u.id, target, 'ancien-mdp');
      const token = await tokenSentTo(target, 'email_change');
      await prisma.user.create({
        data: { mail: target, password: 'x', role: user_role.volunteer },
      });
      await expect(security.confirmEmailChange(token)).rejects.toThrow(
        ConflictException,
      );
      const after = await prisma.user.findUniqueOrThrow({
        where: { id: u.id },
      });
      expect(after.mail).toBe(u.mail);
    });
  });

  describe('changement de mot de passe', () => {
    it('mot de passe actuel exigé ; autres sessions révoquées ; e-mail d’avertissement', async () => {
      const u = await createUser('mdp');
      await expect(
        account.changePassword(u.id, 'faux', 'nouveau-mdp'),
      ).rejects.toThrow(WRONG_PASSWORD_MESSAGE);
      expect(
        await statusOf(
          account.changePassword(u.id, 'ancien-mdp', 'ancien-mdp'),
        ),
      ).toBe(400);

      await expect(
        account.changePassword(u.id, 'ancien-mdp', 'nouveau-mdp'),
      ).resolves.toEqual({ accessToken: 'access', refreshToken: 'refresh' });
      const after = await prisma.user.findUniqueOrThrow({
        where: { id: u.id },
      });
      await expect(argon2.verify(after.password, 'nouveau-mdp')).resolves.toBe(
        true,
      );
      // Le refresh token unique est remplacé : l'ancienne session ne peut plus se renouveler
      expect(after.refreshToken).toBe('hash-nouvelle-session');
      await waitFor(() => sentTo(u.mail, 'password_changed').length === 1);
    });
  });

  describe('compétences et domaines d’intérêt', () => {
    it('remplacement transactionnel, normalisation et dédoublonnage', async () => {
      const u = await createUser('competences');
      const skill = `Premiers secours ${SUFFIX}`;
      await expect(
        profils.replaceMySkills(u.id, [
          { name: `  ${skill}  `, level: 2 },
          { name: skill.toUpperCase(), level: 4 },
          { name: `Cuisine ${SUFFIX}`, level: 1 },
        ]),
      ).resolves.toEqual([
        {
          skill_name: `Cuisine ${SUFFIX}`,
          level: 1,
          status: skill_status.pending,
        },
        { skill_name: skill, level: 4, status: skill_status.pending },
      ]);
      await expect(profils.replaceMySkills(u.id, [])).resolves.toEqual([]);
      // Le catalogue conserve les compétences créées
      await expect(
        prisma.skill.count({ where: { name: skill } }),
      ).resolves.toBe(1);

      await expect(
        profils.replaceMyDomains(u.id, [domainName, domainName]),
      ).resolves.toEqual([domainName]);
      await expect(
        profils.replaceMyDomains(u.id, ['Domaine inexistant 2c']),
      ).rejects.toThrow(BadRequestException);
      await expect(profils.findMyDomains(u.id)).resolves.toEqual([domainName]);
    });

    it('historique : uniquement les affectations réelles (vide pour un nouveau compte)', async () => {
      const u = await createUser('historique');
      await expect(profils.findMyMissions(u.id)).resolves.toEqual([]);
    });
  });

  it('jeton email_change : la nouvelle adresse est stockée, jamais le jeton en clair', async () => {
    const u = await createUser('stockage');
    const target = mailOf('stockage-cible');
    await account.requestEmailChange(u.id, target, 'ancien-mdp');
    const token = await tokenSentTo(target, 'email_change');
    const stored = await prisma.user_token.findFirstOrThrow({
      where: { user_id: u.id, type: user_token_type.email_change },
    });
    expect(stored.new_mail).toBe(target);
    expect(stored.token_hash).not.toContain(token);
  });
});
