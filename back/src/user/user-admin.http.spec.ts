/**
 * Administration des utilisateurs — tests HTTP.
 * Vrais AuthGuard/RolesGuard/ValidationPipe, UserController et UserService ;
 * Prisma, hachage et adresses simulés. Aucune écriture en base réelle.
 */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { user_role } from 'prisma/generated/prisma/enums';
import { PrismaService } from 'prisma/prisma.service';
import { AuthGuard } from 'src/auth/guards/auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { SessionService } from 'src/auth/session.service';
import { AuthService } from 'src/auth/auth.service';
import { AddressService } from 'src/address/address.service';
import { UserController } from './user.controller';
import { SAFE_USER_OMIT, UserService } from './user.service';
import { AccountSecurityService } from 'src/auth/account-security/account-security.service';
import { AccountDeletionService } from 'src/account/account-deletion.service';

const SECRET = 'test-secret-user-admin';
const ADMIN_ID = 1;
const TARGET_ID = 7;

describe('Administration des utilisateurs (HTTP)', () => {
  let app: INestApplication<App>;
  let jwt: JwtService;

  const stored = {
    id: TARGET_ID,
    mail: 'cible@example.org',
    role: user_role.volunteer,
    password: 'hash-mdp',
    refreshToken: 'hash-refresh',
  };
  const prisma = {
    user: {
      findUnique: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn().mockResolvedValue({ id: 50 }),
      update: jest.fn().mockResolvedValue({ id: TARGET_ID }),
      delete: jest.fn(),
    },
    profil: { create: jest.fn(), deleteMany: jest.fn() },
    $transaction: jest.fn((fn: (tx: unknown) => unknown) => fn(prisma)),
  };
  const accountSecurity = {
    issueEmailVerification: jest.fn().mockResolvedValue(undefined),
    invalidateMailTokens: jest.fn().mockResolvedValue({ count: 0 }),
  };
  const accountDeletion = {
    deleteAccount: jest
      .fn()
      .mockResolvedValue({ deleted: true, archivedOrganizations: [] }),
  };
  const authService = {
    hash: jest.fn((v: string) => Promise.resolve(`hashed(${v})`)),
  };

  const as = (userId: number, role: user_role) => ({
    Authorization: `Bearer ${jwt.sign({ userId, role })}`,
  });
  const admin = () => as(ADMIN_ID, user_role.admin);

  beforeAll(async () => {
    process.env.SECRET_KEY = SECRET;
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: SECRET, global: true })],
      controllers: [UserController],
      providers: [
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
        {
          provide: SessionService,
          useValue: {
            isActive: jest.fn().mockResolvedValue({ emailVerified: true }),
          },
        },
        UserService,
        { provide: PrismaService, useValue: prisma },
        { provide: AuthService, useValue: authService },
        { provide: AddressService, useValue: {} },
        { provide: AccountSecurityService, useValue: accountSecurity },
        { provide: AccountDeletionService, useValue: accountDeletion },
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
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.user.findUnique.mockResolvedValue({ ...stored });
    prisma.user.count.mockResolvedValue(0);
  });

  describe('accès administratifs non autorisés', () => {
    // 3 éléments par ligne : sinon it.each transmet le callback `done` de Jest en dernier argument
    const ROUTES: [
      'get' | 'post' | 'patch' | 'delete',
      string,
      object | null,
    ][] = [
      ['get', '/user', null],
      ['get', `/user/${TARGET_ID}`, null],
      ['get', `/user/${TARGET_ID}/details`, null],
      [
        'post',
        '/user',
        {
          mail: 'x@example.org',
          password: 'motdepasse',
          role: 'admin',
          profil: { first_name: 'A', last_name: 'B' },
        },
      ],
      ['patch', `/user/${TARGET_ID}`, { mail: 'x@example.org' }],
      ['patch', `/user/${TARGET_ID}/role`, { role: 'admin' }],
      [
        'patch',
        `/user/admin/${TARGET_ID}/credentials`,
        { password: 'nouveau-mdp' },
      ],
      ['delete', `/user/${TARGET_ID}`, null],
    ];

    it.each(ROUTES)('%s %s : 401 sans jeton', async (method, url, body) => {
      const req = request(app.getHttpServer())[method](url);
      await (body ? req.send(body) : req).expect(401);
    });

    it.each(ROUTES)(
      '%s %s : 403 pour un compte non admin',
      async (method, url, body) => {
        for (const role of [user_role.volunteer]) {
          const req = request(app.getHttpServer())
            [method](url)
            .set(as(TARGET_ID, role));
          await (body ? req.send(body) : req).expect(403);
        }
        expect(prisma.user.update).not.toHaveBeenCalled();
        expect(prisma.user.create).not.toHaveBeenCalled();
        expect(prisma.user.delete).not.toHaveBeenCalled();
      },
    );
  });

  describe('changements de rôle', () => {
    it('PATCH /user/:id/role : rôle valide appliqué, réponse sans donnée sensible', async () => {
      await request(app.getHttpServer())
        .patch(`/user/${TARGET_ID}/role`)
        .set(admin())
        .send({ role: 'admin' })
        .expect(200);
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: TARGET_ID },
        data: { role: 'admin' },
        omit: SAFE_USER_OMIT,
      });
    });

    it('PATCH /user/:id/role : ancien rôle organisateur → 400 (droits par appartenance)', async () => {
      await request(app.getHttpServer())
        .patch(`/user/${TARGET_ID}/role`)
        .set(admin())
        .send({ role: 'organisator' })
        .expect(400);
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('PATCH /user/:id/role : rôle inconnu → 400', async () => {
      await request(app.getHttpServer())
        .patch(`/user/${TARGET_ID}/role`)
        .set(admin())
        .send({ role: 'superadmin' })
        .expect(400);
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it.each([
      ['PATCH /user/:id', `/user/${TARGET_ID}`],
      [
        'PATCH /user/admin/:id/credentials',
        `/user/admin/${TARGET_ID}/credentials`,
      ],
    ])(
      '%s : le rôle ne peut pas être modifié par cette route (400)',
      async (_label, url) => {
        await request(app.getHttpServer())
          .patch(url)
          .set(admin())
          .send({ role: 'admin' })
          .expect(400);
        expect(prisma.user.update).not.toHaveBeenCalled();
      },
    );
  });

  describe('identifiants (mail / mot de passe)', () => {
    it.each([
      ['refreshToken', { refreshToken: 'x' }],
      ['champ inconnu', { is_admin: true }],
      ['profil', { profil: { first_name: 'A' } }],
      ['id', { id: 99 }],
    ])('champ interne refusé : %s → 400', async (_label, body) => {
      await request(app.getHttpServer())
        .patch(`/user/admin/${TARGET_ID}/credentials`)
        .set(admin())
        .send(body)
        .expect(400);
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it.each([
      ['mail invalide', { mail: 'pas-un-mail' }],
      ['mot de passe trop court', { password: 'court' }],
      ['mot de passe non textuel', { password: 12345678 }],
    ])('DTO invalide : %s → 400', async (_label, body) => {
      await request(app.getHttpServer())
        .patch(`/user/admin/${TARGET_ID}/credentials`)
        .set(admin())
        .send(body)
        .expect(400);
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('nouveau mot de passe : haché et sessions du compte révoquées', async () => {
      await request(app.getHttpServer())
        .patch(`/user/admin/${TARGET_ID}/credentials`)
        .set(admin())
        .send({ password: 'nouveau-mdp' })
        .expect(200);
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: TARGET_ID },
        data: { password: 'hashed(nouveau-mdp)', refreshToken: null },
        omit: SAFE_USER_OMIT,
      });
    });

    it.each([`/user/${TARGET_ID}`, `/user/admin/${TARGET_ID}/credentials`])(
      'changement de mail (%s) : sessions conservées, adresse à revérifier',
      async (route) => {
        await request(app.getHttpServer())
          .patch(route)
          .set(admin())
          .send({ mail: 'nouveau@example.org' })
          .expect(200);
        expect(prisma.user.update).toHaveBeenCalledWith({
          where: { id: TARGET_ID },
          data: { mail: 'nouveau@example.org', email_verified_at: null },
          omit: SAFE_USER_OMIT,
        });
        // Liens envoyés à l'ancienne adresse caducs, puis vérification de la nouvelle
        expect(accountSecurity.invalidateMailTokens).toHaveBeenCalledWith(
          prisma,
          TARGET_ID,
        );
        expect(accountSecurity.issueEmailVerification).toHaveBeenCalledWith(
          TARGET_ID,
        );
      },
    );

    it('mot de passe seul : aucune revérification de l’adresse', async () => {
      await request(app.getHttpServer())
        .patch(`/user/${TARGET_ID}`)
        .set(admin())
        .send({ password: 'nouveau-mdp' })
        .expect(200);
      expect(accountSecurity.issueEmailVerification).not.toHaveBeenCalled();
    });

    it('mail déjà utilisé par un autre compte → 409', async () => {
      prisma.user.count.mockResolvedValue(1);
      await request(app.getHttpServer())
        .patch(`/user/admin/${TARGET_ID}/credentials`)
        .set(admin())
        .send({ mail: 'pris@example.org' })
        .expect(409);
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('utilisateur inexistant → 404', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      await request(app.getHttpServer())
        .patch(`/user/admin/999/credentials`)
        .set(admin())
        .send({ password: 'nouveau-mdp' })
        .expect(404);
    });

    it('identifiant non numérique → 400', async () => {
      await request(app.getHttpServer())
        .patch('/user/admin/abc/credentials')
        .set(admin())
        .send({ password: 'nouveau-mdp' })
        .expect(400);
      await request(app.getHttpServer())
        .get('/user/abc')
        .set(admin())
        .expect(400);
    });
  });

  describe('suppression de compte (BL-IDENT-04)', () => {
    it('DELETE /user/:id anonymise via le service dédié, jamais de suppression physique', async () => {
      await request(app.getHttpServer())
        .delete(`/user/${TARGET_ID}`)
        .set(admin())
        .send({ archiveOwnedOrganizations: true })
        .expect(200);
      expect(accountDeletion.deleteAccount).toHaveBeenCalledWith(TARGET_ID, {
        archiveOwnedOrganizations: true,
      });
      expect(prisma.user.delete).not.toHaveBeenCalled();
    });

    it('un admin ne peut pas supprimer son propre compte (403)', async () => {
      await request(app.getHttpServer())
        .delete(`/user/${ADMIN_ID}`)
        .set(admin())
        .expect(403);
      expect(accountDeletion.deleteAccount).not.toHaveBeenCalled();
    });

    it('compte inexistant → 404 ; option invalide → 400', async () => {
      prisma.user.findUnique.mockResolvedValueOnce(null);
      await request(app.getHttpServer())
        .delete('/user/999')
        .set(admin())
        .expect(404);
      await request(app.getHttpServer())
        .delete(`/user/${TARGET_ID}`)
        .set(admin())
        .send({ archiveOwnedOrganizations: 'oui' })
        .expect(400);
      expect(accountDeletion.deleteAccount).not.toHaveBeenCalled();
    });

    it('GET /user ne liste pas les comptes supprimés', async () => {
      await request(app.getHttpServer()).get('/user').set(admin()).expect(200);
      expect(prisma.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { deleted_at: null } }),
      );
    });
  });
  describe('confidentialité des réponses', () => {
    it('GET /user/:id exclut le hash du mot de passe et le refresh token', async () => {
      await request(app.getHttpServer())
        .get(`/user/${TARGET_ID}`)
        .set(admin())
        .expect(200);
      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: TARGET_ID },
        omit: SAFE_USER_OMIT,
      });
    });

    it('POST /user (création back-office) exclut le hash du mot de passe et le refresh token', async () => {
      await request(app.getHttpServer())
        .post('/user')
        .set(admin())
        .send({
          mail: 'nouvel-admin@example.org',
          password: 'motdepasse',
          role: 'admin',
          profil: { first_name: 'A', last_name: 'B' },
        })
        .expect(201);
      expect(prisma.user.create).toHaveBeenCalledWith(
        expect.objectContaining({ omit: SAFE_USER_OMIT }),
      );
      expect(prisma.user.create.mock.calls[0][0].data.password).toBe(
        'hashed(motdepasse)',
      );
      // Compte créé non vérifié : e-mail de vérification envoyé
      expect(prisma.user.create.mock.calls[0][0].data).not.toHaveProperty(
        'email_verified_at',
      );
      expect(accountSecurity.issueEmailVerification).toHaveBeenCalledWith(50);
    });

    it.each([
      ['email_verified_at', new Date().toISOString()],
      ['emailVerified', true],
    ])(
      'POST /user : un admin ne peut pas créer un compte déjà vérifié (%s → 400)',
      async (field, value) => {
        await request(app.getHttpServer())
          .post('/user')
          .set(admin())
          .send({
            mail: 'nouveau@example.org',
            password: 'motdepasse',
            role: 'volunteer',
            profil: { first_name: 'A', last_name: 'B' },
            [field]: value,
          })
          .expect(400);
        expect(prisma.user.create).not.toHaveBeenCalled();
        expect(accountSecurity.issueEmailVerification).not.toHaveBeenCalled();
      },
    );

    it('GET /user ne sélectionne ni mot de passe ni refresh token', async () => {
      await request(app.getHttpServer()).get('/user').set(admin()).expect(200);
      const { select } = prisma.user.findMany.mock.calls[0][0];
      expect(select.password).toBeUndefined();
      expect(select.refreshToken).toBeUndefined();
    });

    it('SAFE_USER_OMIT couvre bien les champs sensibles', () => {
      expect(SAFE_USER_OMIT).toEqual({ password: true, refreshToken: true });
    });
  });
});
