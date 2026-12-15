import { demoRecruitment, seedDemoRecruitment } from './demo-recruitment';
import type { Prisma } from 'prisma/generated/prisma/client';

describe('Activité de recrutement fictive', () => {
  it('alterne créneaux partiels et événements complets avec le bon état de candidature', () => {
    expect(demoRecruitment(6, 8, 0)).toEqual({
      accepted: 6,
      pending: 'waitlisted',
    });
    expect(demoRecruitment(7, 8, 1)).toEqual({
      accepted: 7,
      pending: 'waitlisted',
    });
    expect(demoRecruitment(6, 10, 0)).toEqual({
      accepted: 1,
      pending: 'in_progress',
    });
  });

  it('génère des décisions et des messages par les seuls comptes fictifs fournis', async () => {
    const tx = {
      user_apply_task: { createMany: jest.fn().mockResolvedValue({}) },
      task_assign: { createMany: jest.fn().mockResolvedValue({}) },
      chat_room: { update: jest.fn().mockResolvedValue({}) },
    };
    const volunteers = [22, 23, 24, 25, 26, 27, 28, 29];
    await seedDemoRecruitment(
      tx as unknown as Prisma.TransactionClient,
      {
        owner: 11,
        room: 20,
        published: new Date('2026-12-01T10:00:00Z'),
        slots: [{ id: 21, capacity: 7, task: 30 }],
      },
      volunteers,
      8,
    );
    const [applications] = tx.user_apply_task.createMany.mock.calls[0] as [
      { data: Prisma.user_apply_taskCreateManyInput[] },
    ];
    const [assignments] = tx.task_assign.createMany.mock.calls[0] as [
      { data: Prisma.task_assignCreateManyInput[] },
    ];
    expect(assignments.data).toHaveLength(7);
    expect(new Set(applications.data.map(({ user_id }) => user_id))).toEqual(
      new Set(volunteers),
    );
    expect(
      applications.data.filter(({ state }) => state === 'waitlisted'),
    ).toHaveLength(1);
    expect(tx.chat_room.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 20 } }),
    );
  });
});
