import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { user_role } from 'prisma/generated/prisma/enums';
import { EventService } from './event.service';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';

const OWNER: AuthUser = { userId: 1, role: user_role.organisator };
const OTHER_ORGANISATOR: AuthUser = { userId: 2, role: user_role.organisator };
const ADMIN: AuthUser = { userId: 99, role: user_role.admin };

const OWNED_ORG = { id: 10, user_id: OWNER.userId, status: 'active' };
const FOREIGN_ORG = {
  id: 20,
  user_id: OTHER_ORGANISATOR.userId,
  status: 'active',
};

const address = {
  num: '1',
  street: 'Rue A',
  city: 'Paris',
  postal_code: '75001',
  country: 'France',
};

function buildService() {
  const prisma = {
    organization: {
      findUnique: jest.fn(({ where }) =>
        Promise.resolve(
          [OWNED_ORG, FOREIGN_ORG].find((o) => o.id === where.id) ?? null,
        ),
      ),
    },
    event: {
      // Événement 5 appartient à l'association 10 (OWNER)
      findUnique: jest.fn(({ select }) =>
        Promise.resolve(
          select?.organization
            ? {
                id: 5,
                organization_id: 10,
                organization: { user_id: OWNER.userId },
              }
            : { address_id: 7 },
        ),
      ),
      create: jest
        .fn()
        .mockResolvedValue({ id: 5, task: [], organization: { name: 'Club' } }),
      update: jest.fn().mockResolvedValue({ id: 5 }),
    },
    task_assign: { count: jest.fn().mockResolvedValue(0) },
    task: { delete: jest.fn() },
  };
  const domainService = { findOne: jest.fn().mockResolvedValue({}) };
  const clubService = {
    findOne: jest.fn().mockResolvedValue({ name: 'Club' }),
  };
  const categoryService = { findOne: jest.fn().mockResolvedValue({}) };
  const geocodingService = {
    geocodeAddress: jest.fn().mockResolvedValue({ latitude: 1, longitude: 2 }),
  };
  const taskService = { findAllTaskOneEvent: jest.fn().mockResolvedValue([]) };
  const service = new EventService(
    prisma as any,
    domainService as any,
    clubService as any,
    categoryService as any,
    geocodingService,
    taskService as any,
    new ResourceAccessService(prisma as any),
  );
  return { service, prisma };
}

const draft = (organization_id?: number) =>
  ({
    name: 'Evt',
    isPublish: false,
    address,
    Tasks: [],
    organization_id,
  }) as any;

describe('EventService — autorisations', () => {
  describe('create (S4)', () => {
    it("crée un événement pour une association de l'organisateur", async () => {
      const { service, prisma } = buildService();
      await expect(service.create(draft(10), OWNER)).resolves.toBeDefined();
      expect(prisma.event.create).toHaveBeenCalledTimes(1);
    });

    it("refuse la création pour l'association d'un autre utilisateur", async () => {
      const { service, prisma } = buildService();
      await expect(service.create(draft(20), OWNER)).rejects.toThrow(
        ForbiddenException,
      );
      expect(prisma.event.create).not.toHaveBeenCalled();
    });

    it('refuse la création sans association pour un organisateur', async () => {
      const { service, prisma } = buildService();
      await expect(service.create(draft(undefined), OWNER)).rejects.toThrow(
        BadRequestException,
      );
      expect(prisma.event.create).not.toHaveBeenCalled();
    });

    it("autorise un admin à créer pour n'importe quelle association", async () => {
      const { service } = buildService();
      await expect(service.create(draft(20), ADMIN)).resolves.toBeDefined();
    });
  });

  describe('update (S3)', () => {
    it('autorise le propriétaire à modifier son événement', async () => {
      const { service, prisma } = buildService();
      await expect(service.update(5, draft(10), OWNER)).resolves.toEqual({
        id: 5,
      });
      expect(prisma.event.update).toHaveBeenCalledTimes(1);
    });

    it("refuse la modification par un organisateur d'une autre association, sans aucune écriture", async () => {
      const { service, prisma } = buildService();
      await expect(
        service.update(5, draft(10), OTHER_ORGANISATOR),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.event.update).not.toHaveBeenCalled();
      expect(prisma.task.delete).not.toHaveBeenCalled();
    });

    it('refuse la modification même en brouillon (isPublish=false) par un tiers', async () => {
      const { service, prisma } = buildService();
      await expect(
        service.update(5, { isPublish: false } as any, OTHER_ORGANISATOR),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.event.update).not.toHaveBeenCalled();
    });

    it("refuse le transfert de son événement vers l'association d'un autre utilisateur", async () => {
      const { service, prisma } = buildService();
      await expect(service.update(5, draft(20), OWNER)).rejects.toThrow(
        ForbiddenException,
      );
      expect(prisma.event.update).not.toHaveBeenCalled();
    });

    it("n'écrit jamais l'id d'adresse fourni dans le corps", async () => {
      const { service, prisma } = buildService();
      await service.update(
        5,
        { ...draft(10), address: { ...address, id: 12345 } },
        OWNER,
      );
      const data = prisma.event.update.mock.calls[0][0].data;
      expect(data.address.update.data).not.toHaveProperty('id');
      expect(data.address.update.where).toEqual({ id: 7 });
    });
  });
});
