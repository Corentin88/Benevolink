import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { user_role } from 'prisma/generated/prisma/enums';
import { ResourceAccessService, AuthUser } from './resource-access.service';

const OWNER: AuthUser = { userId: 1, role: user_role.organisator };
const OTHER_ORGANISATOR: AuthUser = { userId: 2, role: user_role.organisator };
const VOLUNTEER: AuthUser = { userId: 3, role: user_role.volunteer };
const ADMIN: AuthUser = { userId: 99, role: user_role.admin };

describe('ResourceAccessService', () => {
  let prisma: {
    organization: { findUnique: jest.Mock };
    event: { findUnique: jest.Mock };
  };
  let service: ResourceAccessService;

  beforeEach(() => {
    prisma = {
      organization: { findUnique: jest.fn() },
      event: { findUnique: jest.fn() },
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
      is_publish: false,
      organization: { user_id: OWNER.userId },
    };
    const published = {
      is_publish: true,
      organization: { user_id: OWNER.userId },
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
});
