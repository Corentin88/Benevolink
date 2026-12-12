/**
 * Jalon 2c — routes du compte connecté (/account) et du profil (/profil/me/*) — tests HTTP.
 * Vrais AuthGuard/RolesGuard/ValidationPipe et contrôleurs ; services simulés.
 */
import {
  BadRequestException,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { user_role } from 'prisma/generated/prisma/enums';
import { AuthGuard } from 'src/auth/guards/auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { SessionService } from 'src/auth/session.service';
import { AuthService } from 'src/auth/auth.service';
import { AccountSecurityService } from 'src/auth/account-security/account-security.service';
import { ProfilController } from 'src/profil/profil.controller';
import { ProfilService } from 'src/profil/profil.service';
import {
  AdminSkillController,
  SkillController,
} from 'src/skill/skill.controller';
import { SkillService } from 'src/skill/skill.service';
import { AccountController } from './account.controller';
import { AccountService } from './account.service';

const SECRET = 'test-secret-account';
const USER_ID = 12;

describe('Compte et profil du compte connecté (HTTP)', () => {
  let app: INestApplication<App>;
  let jwt: JwtService;

  const accountService = {
    overview: jest.fn().mockResolvedValue({ id: USER_ID, isOrganizer: false }),
    changePassword: jest
      .fn()
      .mockResolvedValue({ accessToken: 'acc', refreshToken: 'ref' }),
    deletionPreview: jest.fn().mockResolvedValue({ isAdmin: false }),
    deleteOwnAccount: jest
      .fn()
      .mockResolvedValue({ deleted: true, archivedOrganizations: [] }),
    requestEmailChange: jest
      .fn()
      .mockResolvedValue({ pendingMail: 'nouvelle@example.org' }),
  };
  const accountSecurity = {
    cancelEmailChange: jest.fn().mockResolvedValue({ cancelled: true }),
    confirmEmailChange: jest
      .fn()
      .mockResolvedValue({ mail: 'nouvelle@example.org' }),
  };
  const authService = { insertCookie: jest.fn() };
  const profilService = {
    findMySkills: jest.fn().mockResolvedValue([]),
    replaceMySkills: jest.fn().mockResolvedValue([]),
    findMyDomains: jest.fn().mockResolvedValue([]),
    replaceMyDomains: jest.fn().mockResolvedValue([]),
    findMyMissions: jest.fn().mockResolvedValue([]),
  };
  const skillService = {
    search: jest.fn().mockResolvedValue([]),
    adminList: jest.fn().mockResolvedValue([]),
    setStatus: jest.fn().mockResolvedValue({}),
    merge: jest.fn().mockResolvedValue({}),
    createApproved: jest.fn().mockResolvedValue({}),
  };

  const as = (role: user_role = user_role.volunteer) => ({
    Authorization: `Bearer ${jwt.sign({ userId: USER_ID, role })}`,
  });

  beforeAll(async () => {
    process.env.SECRET_KEY = SECRET;
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: SECRET, global: true })],
      controllers: [
        AccountController,
        ProfilController,
        SkillController,
        AdminSkillController,
      ],
      providers: [
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
        {
          provide: SessionService,
          useValue: {
            isActive: jest.fn().mockResolvedValue({ emailVerified: true }),
          },
        },
        { provide: AccountService, useValue: accountService },
        { provide: AccountSecurityService, useValue: accountSecurity },
        { provide: AuthService, useValue: authService },
        { provide: ProfilService, useValue: profilService },
        { provide: SkillService, useValue: skillService },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    jwt = moduleRef.get(JwtService);
  });

  afterAll(() => app.close());
  beforeEach(() => jest.clearAllMocks());

  describe('authentification requise', () => {
    it.each([
      ['get', '/account'],
      ['patch', '/account/password'],
      ['post', '/account/email'],
      ['delete', '/account/email'],
      ['get', '/profil/me/skills'],
      ['put', '/profil/me/skills'],
      ['get', '/profil/me/domains'],
      ['put', '/profil/me/domains'],
      ['get', '/profil/me/missions'],
      ['get', '/skill'],
    ] as const)('%s %s : 401 sans jeton', async (method, url) => {
      await request(app.getHttpServer())[method](url).expect(401);
    });

    it('POST /account/email/confirm est public (lien ouvert sans session)', async () => {
      await request(app.getHttpServer())
        .post('/account/email/confirm')
        .send({ token: 'abc' })
        .expect(200);
      expect(accountSecurity.confirmEmailChange).toHaveBeenCalledWith('abc');
    });
  });

  describe('le compte ciblé est toujours celui du jeton', () => {
    it.each([user_role.volunteer, user_role.admin])(
      'GET /account (%s)',
      async (role) => {
        await request(app.getHttpServer())
          .get('/account')
          .set(as(role))
          .expect(200);
        expect(accountService.overview).toHaveBeenCalledWith(USER_ID);
      },
    );

    it('PATCH /account/password : nouvelle session (cookie) et jeton d’accès seul dans la réponse', async () => {
      const res = await request(app.getHttpServer())
        .patch('/account/password')
        .set(as())
        .send({ currentPassword: 'ancien-mdp', newPassword: 'nouveau-mdp' })
        .expect(200);
      expect(res.body).toEqual({ accessToken: 'acc' });
      expect(accountService.changePassword).toHaveBeenCalledWith(
        USER_ID,
        'ancien-mdp',
        'nouveau-mdp',
      );
      expect(authService.insertCookie).toHaveBeenCalledWith(
        'refresh_token',
        'ref',
        expect.anything(),
      );
    });

    it('mot de passe actuel incorrect → 400 sans nouvelle session', async () => {
      accountService.changePassword.mockRejectedValueOnce(
        new BadRequestException('Mot de passe actuel incorrect.'),
      );
      await request(app.getHttpServer())
        .patch('/account/password')
        .set(as())
        .send({ currentPassword: 'faux', newPassword: 'nouveau-mdp' })
        .expect(400);
      expect(authService.insertCookie).not.toHaveBeenCalled();
    });

    it('POST /account/email : 202 et mot de passe transmis', async () => {
      await request(app.getHttpServer())
        .post('/account/email')
        .set(as())
        .send({ mail: 'nouvelle@example.org', currentPassword: 'ancien-mdp' })
        .expect(202);
      expect(accountService.requestEmailChange).toHaveBeenCalledWith(
        USER_ID,
        'nouvelle@example.org',
        'ancien-mdp',
      );
    });
  });

  describe('validation des DTO → 400', () => {
    it.each([
      [
        '/account/password',
        'patch',
        { currentPassword: 'x', newPassword: 'court' },
      ],
      ['/account/password', 'patch', { newPassword: 'nouveau-mdp' }],
      [
        '/account/password',
        'patch',
        { currentPassword: 'x', newPassword: 'nouveau-mdp', userId: 1 },
      ],
      ['/account/email', 'post', { mail: 'pas-un-mail', currentPassword: 'x' }],
      ['/account/email', 'post', { mail: 'a@example.org' }],
      ['/profil/me/skills', 'put', { skills: [{ name: 'Cuisine', level: 6 }] }],
      ['/profil/me/skills', 'put', { skills: [{ name: '', level: 3 }] }],
      [
        '/profil/me/skills',
        'put',
        { skills: [{ name: 'Cuisine', level: 2.5 }] },
      ],
      [
        '/profil/me/skills',
        'put',
        {
          skills: Array.from({ length: 31 }, (_, i) => ({
            name: `S${i}`,
            level: 1,
          })),
        },
      ],
      ['/profil/me/skills', 'put', { skills: 'Cuisine' }],
      ['/profil/me/domains', 'put', { domains: [42] }],
      [
        '/profil/me/domains',
        'put',
        { domains: Array.from({ length: 21 }, (_, i) => `D${i}`) },
      ],
      ['/profil/modifyProfil', 'patch', { phone_number: '<script>' }],
      [
        '/profil/modifyProfil',
        'patch',
        { profil_picture: 'javascript:alert(1)' },
      ],
      ['/profil/modifyProfil', 'patch', { user_id: 99 }],
    ] as const)('%s (%s) %j', async (url, method, body) => {
      await request(app.getHttpServer())
        [method](url)
        .set(as())
        .send(body)
        .expect(400);
      expect(accountService.changePassword).not.toHaveBeenCalled();
      expect(accountService.requestEmailChange).not.toHaveBeenCalled();
      expect(profilService.replaceMySkills).not.toHaveBeenCalled();
      expect(profilService.replaceMyDomains).not.toHaveBeenCalled();
    });
  });

  describe('suppression du compte connecté', () => {
    it.each([
      ['get', '/account/deletion'],
      ['delete', '/account/deletion'],
    ] as const)('%s %s : 401 sans jeton', async (method, url) => {
      await request(app.getHttpServer())[method](url).expect(401);
      expect(accountService.deleteOwnAccount).not.toHaveBeenCalled();
    });

    it.each([
      [{ currentPassword: 'mdp', confirmation: 'supprimer' }],
      [{ currentPassword: 'mdp' }],
      [{ confirmation: 'SUPPRIMER' }],
      [{ currentPassword: 'mdp', confirmation: 'SUPPRIMER', userId: 99 }],
      [
        {
          currentPassword: 'mdp',
          confirmation: 'SUPPRIMER',
          archiveOwnedOrganizations: 'oui',
        },
      ],
    ])('confirmation incomplète ou champ interdit → 400 (%j)', async (body) => {
      await request(app.getHttpServer())
        .delete('/account/deletion')
        .set(as())
        .send(body)
        .expect(400);
      expect(accountService.deleteOwnAccount).not.toHaveBeenCalled();
    });

    it('suppression du compte du jeton, cookie de session effacé', async () => {
      const res = await request(app.getHttpServer())
        .delete('/account/deletion')
        .set(as())
        .send({
          currentPassword: 'mdp',
          confirmation: 'SUPPRIMER',
          archiveOwnedOrganizations: true,
        })
        .expect(200);
      expect(accountService.deleteOwnAccount).toHaveBeenCalledWith(
        USER_ID,
        'mdp',
        { archiveOwnedOrganizations: true },
      );
      expect(String(res.headers['set-cookie'])).toMatch(/refresh_token=;/);
    });
  });

  describe('administration du catalogue de compétences', () => {
    it.each([
      ['get', '/admin/skills'],
      ['post', '/admin/skills'],
      ['patch', '/admin/skills/Cuisine/status'],
      ['post', '/admin/skills/Cuisine/merge'],
    ] as const)('%s %s : 403 pour un compte non admin', async (method, url) => {
      await request(app.getHttpServer())
        [method](url)
        .set(as())
        .send({})
        .expect(403);
      expect(skillService.adminList).not.toHaveBeenCalled();
      expect(skillService.setStatus).not.toHaveBeenCalled();
      expect(skillService.merge).not.toHaveBeenCalled();
      expect(skillService.createApproved).not.toHaveBeenCalled();
    });

    it('admin : statut limité à approved / rejected', async () => {
      await request(app.getHttpServer())
        .patch('/admin/skills/Cuisine/status')
        .set(as(user_role.admin))
        .send({ status: 'pending' })
        .expect(400);
      await request(app.getHttpServer())
        .patch('/admin/skills/Cuisine/status')
        .set(as(user_role.admin))
        .send({ status: 'approved' })
        .expect(200);
      expect(skillService.setStatus).toHaveBeenCalledWith(
        'Cuisine',
        'approved',
      );
    });
  });
  it('PUT /profil/me/skills et /domains portent sur le compte connecté', async () => {
    await request(app.getHttpServer())
      .put('/profil/me/skills')
      .set(as())
      .send({ skills: [{ name: 'Cuisine', level: 3 }] })
      .expect(200);
    expect(profilService.replaceMySkills).toHaveBeenCalledWith(USER_ID, [
      { name: 'Cuisine', level: 3 },
    ]);
    await request(app.getHttpServer())
      .put('/profil/me/domains')
      .set(as())
      .send({ domains: ['Sport'] })
      .expect(200);
    expect(profilService.replaceMyDomains).toHaveBeenCalledWith(USER_ID, [
      'Sport',
    ]);
  });
});
