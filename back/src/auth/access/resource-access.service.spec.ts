import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import {
  event_status,
  organization_status,
  user_role,
} from 'prisma/generated/prisma/enums';
import { ResourceAccessService, AuthUser } from './resource-access.service';

const OWNER: AuthUser = { userId: 1, role: user_role.volunteer };
const OTHER_ORGANISATOR: AuthUser = { userId: 2, role: user_role.volunteer };
const VOLUNTEER: AuthUser = { userId: 3, role: user_role.volunteer };
const ADMIN: AuthUser = { userId: 99, role: user_role.admin };
// Gestionnaire invité : peut avoir le rôle volunteer
const MANAGER: AuthUser = { userId: 4, role: user_role.volunteer };

describe('ResourceAccessService', () => {
  let prisma: {
    organization: { findUnique: jest.Mock };
    event: { findUnique: jest.Mock };
    user: { findUnique: jest.Mock };
  };
  let service: ResourceAccessService;

  beforeEach(() => {
    prisma = {
      organization: { findUnique: jest.fn() },
      event: { findUnique: jest.fn() },
      user: { findUnique: jest.fn() },
    };
    service = new ResourceAccessService(prisma as any);
  });

  describe('assertCanManageOrganization', () => {
    beforeEach(() =>
      prisma.organization.findUnique.mockResolvedValue({
        id: 10,
        user_id: OWNER.userId,
      }),
    );

    it('autorise le propriétaire', async () => {
      await expect(
        service.assertCanManageOrganization(10, OWNER),
      ).resolves.toEqual({ id: 10, user_id: 1 });
    });

    it('autorise un admin', async () => {
      await expect(
        service.assertCanManageOrganization(10, ADMIN),
      ).resolves.toBeDefined();
    });

    it("refuse un organisateur d'une autre association", async () => {
      await expect(
        service.assertCanManageOrganization(10, OTHER_ORGANISATOR),
      ).rejects.toThrow(ForbiddenException);
    });

    it('refuse un bénévole', async () => {
      await expect(
        service.assertCanManageOrganization(10, VOLUNTEER),
      ).rejects.toThrow(ForbiddenException);
    });

    it('refuse un utilisateur non authentifié sans interroger la base', async () => {
      await expect(
        service.assertCanManageOrganization(10, undefined),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.organization.findUnique).not.toHaveBeenCalled();
    });

    it("renvoie 404 si l'association n'existe pas", async () => {
      prisma.organization.findUnique.mockResolvedValue(null);
      await expect(
        service.assertCanManageOrganization(10, OWNER),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('canViewEvent / assertCanViewEvent', () => {
    const draft = {
      status: event_status.draft,
      organization: {
        user_id: OWNER.userId,
        status: organization_status.active,
      },
    };
    const published = {
      status: event_status.published,
      organization: {
        user_id: OWNER.userId,
        status: organization_status.active,
      },
    };

    it('un événement publié est visible par tous, y compris anonymes', () => {
      for (const user of [
        undefined,
        VOLUNTEER,
        OTHER_ORGANISATOR,
        OWNER,
        ADMIN,
      ]) {
        expect(service.canViewEvent(published, user)).toBe(true);
      }
    });

    it('un brouillon est visible par son gestionnaire et un admin uniquement', () => {
      expect(service.canViewEvent(draft, OWNER)).toBe(true);
      expect(service.canViewEvent(draft, ADMIN)).toBe(true);
      expect(service.canViewEvent(draft, OTHER_ORGANISATOR)).toBe(false);
      expect(service.canViewEvent(draft, VOLUNTEER)).toBe(false);
      expect(service.canViewEvent(draft, undefined)).toBe(false);
    });

    it('assertCanViewEvent renvoie 404 pour un brouillon non autorisé', async () => {
      prisma.event.findUnique.mockResolvedValue({ id: 5, ...draft });
      await expect(service.assertCanViewEvent(5, VOLUNTEER)).rejects.toThrow(
        NotFoundException,
      );
      await expect(service.assertCanViewEvent(5, OWNER)).resolves.toBeDefined();
    });
  });

  describe('assertCanManageEvent', () => {
    beforeEach(() =>
      prisma.event.findUnique.mockResolvedValue({
        id: 5,
        organization_id: 10,
        organization: { user_id: OWNER.userId },
      }),
    );

    it("autorise le propriétaire de l'association de l'événement", async () => {
      await expect(
        service.assertCanManageEvent(5, OWNER),
      ).resolves.toMatchObject({ id: 5, organization_id: 10 });
    });

    it('autorise un admin', async () => {
      await expect(
        service.assertCanManageEvent(5, ADMIN),
      ).resolves.toBeDefined();
    });

    it("refuse un organisateur d'une autre association", async () => {
      await expect(
        service.assertCanManageEvent(5, OTHER_ORGANISATOR),
      ).rejects.toThrow(ForbiddenException);
    });

    it('refuse un bénévole', async () => {
      await expect(service.assertCanManageEvent(5, VOLUNTEER)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('refuse un utilisateur non authentifié', async () => {
      await expect(service.assertCanManageEvent(5, undefined)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it("réserve à l'admin un événement sans association", async () => {
      prisma.event.findUnique.mockResolvedValue({
        id: 5,
        organization_id: null,
        organization: null,
      });
      await expect(service.assertCanManageEvent(5, OWNER)).rejects.toThrow(
        ForbiddenException,
      );
      await expect(
        service.assertCanManageEvent(5, ADMIN),
      ).resolves.toBeDefined();
    });

    it("renvoie 404 si l'événement n'existe pas", async () => {
      prisma.event.findUnique.mockResolvedValue(null);
      await expect(service.assertCanManageEvent(5, OWNER)).rejects.toThrow(
        NotFoundException,
      );
    });
  });
  describe('gestionnaires (jalon 2a)', () => {
    const withManager = {
      id: 10,
      user_id: OWNER.userId,
      status: organization_status.active,
      organization_manager: [{ user_id: MANAGER.userId }],
    };
    const withoutManagerRow = {
      ...withManager,
      organization_manager: [],
    };

    it('isOrganizationManager : propriétaire ou gestionnaire', () => {
      expect(service.isOrganizationManager(withManager, OWNER)).toBe(true);
      expect(service.isOrganizationManager(withManager, MANAGER)).toBe(true);
      expect(service.isOrganizationManager(withManager, VOLUNTEER)).toBe(false);
      expect(service.isOrganizationOwner(withManager, MANAGER)).toBe(false);
    });

    it('un gestionnaire (même volunteer) peut gérer l’association et ses événements', async () => {
      prisma.organization.findUnique.mockResolvedValue(withManager);
      await expect(
        service.assertCanManageOrganization(10, MANAGER),
      ).resolves.toBeDefined();
      prisma.event.findUnique.mockResolvedValue({
        id: 5,
        organization_id: 10,
        organization: withManager,
      });
      await expect(
        service.assertCanManageEvent(5, MANAGER),
      ).resolves.toBeDefined();
    });

    it('filtre les gestionnaires sur l’utilisateur courant', async () => {
      prisma.organization.findUnique.mockResolvedValue(withoutManagerRow);
      await expect(
        service.assertCanManageOrganization(10, MANAGER),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.organization.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          select: expect.objectContaining({
            organization_manager: expect.objectContaining({
              where: { user_id: MANAGER.userId },
            }),
          }),
        }),
      );
    });

    it('assertOrganizationOwner refuse un gestionnaire et un admin', async () => {
      prisma.organization.findUnique.mockResolvedValue(withManager);
      await expect(
        service.assertOrganizationOwner(10, OWNER),
      ).resolves.toBeDefined();
      await expect(
        service.assertOrganizationOwner(10, MANAGER),
      ).rejects.toThrow(ForbiddenException);
      await expect(service.assertOrganizationOwner(10, ADMIN)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('assertOrganizationMember refuse un non-membre', async () => {
      prisma.organization.findUnique.mockResolvedValue(withManager);
      await expect(
        service.assertOrganizationMember(10, MANAGER),
      ).resolves.toBeDefined();
      await expect(
        service.assertOrganizationMember(10, VOLUNTEER),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('statut de l’association', () => {
    it.each([organization_status.archived, organization_status.suspended])(
      'assertOrganizationActive : 409 si %s',
      async (status) => {
        prisma.organization.findUnique.mockResolvedValue({ id: 10, status });
        await expect(service.assertOrganizationActive(10)).rejects.toThrow(
          ConflictException,
        );
      },
    );

    it('assertOrganizationActive : passe si active, 404 si inexistante', async () => {
      prisma.organization.findUnique.mockResolvedValue({
        id: 10,
        status: organization_status.active,
      });
      await expect(service.assertOrganizationActive(10)).resolves.toBeDefined();
      prisma.organization.findUnique.mockResolvedValue(null);
      await expect(service.assertOrganizationActive(10)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('un événement publié d’une association suspendue n’est visible que de ses membres et des admins', () => {
      const event = {
        status: event_status.published,
        organization: {
          user_id: OWNER.userId,
          status: organization_status.suspended,
          organization_manager: [{ user_id: MANAGER.userId }],
        },
      };
      expect(service.canViewEvent(event, undefined)).toBe(false);
      expect(service.canViewEvent(event, VOLUNTEER)).toBe(false);
      expect(service.canViewEvent(event, OWNER)).toBe(true);
      expect(service.canViewEvent(event, MANAGER)).toBe(true);
      expect(service.canViewEvent(event, ADMIN)).toBe(true);
    });
  });

  describe('assertEmailVerified (jalon 2b)', () => {
    it('utilise l’état fourni par l’AuthGuard sans requête', async () => {
      await expect(
        service.assertEmailVerified({ ...VOLUNTEER, emailVerified: true }),
      ).resolves.toBeUndefined();
      await expect(
        service.assertEmailVerified({ ...VOLUNTEER, emailVerified: false }),
      ).rejects.toMatchObject({
        response: { code: 'EMAIL_NOT_VERIFIED' },
        status: 403,
      });
      expect(prisma.user.findUnique).not.toHaveBeenCalled();
    });

    it('relit la base si l’état est absent', async () => {
      prisma.user.findUnique.mockResolvedValueOnce({ email_verified_at: null });
      await expect(service.assertEmailVerified(VOLUNTEER)).rejects.toThrow(
        ForbiddenException,
      );
      prisma.user.findUnique.mockResolvedValueOnce({
        email_verified_at: new Date(),
      });
      await expect(
        service.assertEmailVerified(VOLUNTEER),
      ).resolves.toBeUndefined();
    });

    it('refuse un utilisateur non authentifié', async () => {
      await expect(service.assertEmailVerified(undefined)).rejects.toThrow(
        ForbiddenException,
      );
    });
  });
});
