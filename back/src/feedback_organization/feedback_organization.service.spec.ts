import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { user_role } from 'prisma/generated/prisma/enums';
import { FeedbackOrganizationService } from './feedback_organization.service';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';

const OWNER: AuthUser = { userId: 1, role: user_role.organisator };
const OTHER_ORGANISATOR: AuthUser = { userId: 2, role: user_role.organisator };
const ADMIN: AuthUser = { userId: 99, role: user_role.admin };

function buildService(
  eventOrg: { organization_id: number | null; owner: number | null } = {
    organization_id: 10,
    owner: 1,
  },
) {
  const prisma = {
    event: {
      findUnique: jest.fn(({ select }) =>
        Promise.resolve(
          select?.task
            ? {
                id: 5,
                name: 'Evt',
                end: null,
                organization_id: eventOrg.organization_id,
                task: [],
              }
            : {
                id: 5,
                organization_id: eventOrg.organization_id,
                organization:
                  eventOrg.owner === null ? null : { user_id: eventOrg.owner },
              },
        ),
      ),
    },
    // Tâche 100 (événement 5) : bénévole 30 assigné
    task_assign: {
      findMany: jest.fn().mockResolvedValue([{ task_id: 100, user_id: 30 }]),
    },
    feedback_organization: {
      create: jest.fn((args) => args),
      findMany: jest.fn().mockResolvedValue([]),
    },
    $transaction: jest.fn((ops) => Promise.resolve(ops)),
    organization: { findFirst: jest.fn() },
  };
  const service = new FeedbackOrganizationService(
    prisma as any,
    new ResourceAccessService(prisma as any),
  );
  return { service, prisma };
}

const fb = (user_id: number, task_id: number) =>
  ({ recommendation: true, user_id, task_id }) as any;

describe('FeedbackOrganizationService — autorisations (S6)', () => {
  describe('createMany', () => {
    it("enregistre les évaluations de l'organisateur de l'événement", async () => {
      const { service, prisma } = buildService();
      const result = await service.createMany(5, [fb(30, 100)], OWNER);
      expect(result).toHaveLength(1);
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      // Le contrôle des assignations est borné à l'événement de l'URL
      expect(prisma.task_assign.findMany.mock.calls[0][0].where.task).toEqual({
        event_id: 5,
      });
    });

    it("refuse un organisateur d'une autre association", async () => {
      const { service, prisma } = buildService();
      await expect(
        service.createMany(5, [fb(30, 100)], OTHER_ORGANISATOR),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.feedback_organization.create).not.toHaveBeenCalled();
    });

    it('refuse un utilisateur non authentifié', async () => {
      const { service } = buildService();
      await expect(
        service.createMany(5, [fb(30, 100)], undefined as any),
      ).rejects.toThrow(ForbiddenException);
    });

    it("refuse une évaluation d'un bénévole non assigné à la tâche", async () => {
      const { service, prisma } = buildService();
      await expect(service.createMany(5, [fb(31, 100)], OWNER)).rejects.toThrow(
        ForbiddenException,
      );
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it("refuse une tâche n'appartenant pas à l'événement (tout ou rien)", async () => {
      const { service, prisma } = buildService();
      await expect(
        service.createMany(5, [fb(30, 100), fb(30, 999)], OWNER),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('refuse les doublons dans un même envoi', async () => {
      const { service } = buildService();
      await expect(
        service.createMany(5, [fb(30, 100), fb(30, 100)], OWNER),
      ).rejects.toThrow(BadRequestException);
    });

    it('autorise un admin', async () => {
      const { service } = buildService();
      await expect(
        service.createMany(5, [fb(30, 100)], ADMIN),
      ).resolves.toHaveLength(1);
    });
  });

  describe('getFeedbackPageData', () => {
    it("refuse un organisateur d'une autre association", async () => {
      const { service } = buildService();
      await expect(
        service.getFeedbackPageData(5, OTHER_ORGANISATOR),
      ).rejects.toThrow(ForbiddenException);
    });

    it("refuse l'accès à un événement sans association (régression : organization_id null)", async () => {
      const { service } = buildService({ organization_id: null, owner: null });
      await expect(service.getFeedbackPageData(5, OWNER)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it("autorise l'organisateur de l'événement", async () => {
      const { service } = buildService();
      await expect(
        service.getFeedbackPageData(5, OWNER),
      ).resolves.toMatchObject({ event: { id: 5 } });
    });
  });
});
