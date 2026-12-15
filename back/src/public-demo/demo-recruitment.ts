import type { Prisma } from 'prisma/generated/prisma/client';

const MINUTE = 60_000;

export function demoRecruitment(
  capacity: number,
  series: number,
  index: number,
) {
  const full = series % 4 === 0 || (series + index) % 4 === 1;
  return {
    accepted: full ? capacity : 1 + ((series + index) % (capacity - 1)),
    pending: full ? 'waitlisted' : 'in_progress',
  } as const;
}

export async function seedDemoRecruitment(
  tx: Prisma.TransactionClient,
  event: {
    owner: number;
    room: number;
    published: Date;
    slots: { id: number; capacity: number; task: number }[];
  },
  volunteers: number[],
  series: number,
) {
  const applications: Prisma.user_apply_taskCreateManyInput[] = [];
  const assignments: Prisma.task_assignCreateManyInput[] = [];
  const appliedAt = new Date(event.published.getTime() + 10 * MINUTE);
  const decidedAt = new Date(event.published.getTime() + 25 * MINUTE);
  for (const [index, slot] of event.slots.entries()) {
    const { accepted, pending } = demoRecruitment(slot.capacity, series, index);
    const common = {
      task_id: slot.task,
      slot_id: slot.id,
      active_slot_id: slot.id,
      slot_task: [],
    };
    const start = (series + index) % volunteers.length;
    const participant = (offset: number) =>
      volunteers[(start + offset) % volunteers.length];
    for (let offset = 0; offset < accepted; offset++) {
      const user_id = participant(offset);
      applications.push({
        ...common,
        user_id,
        state: 'accept',
        created_at: appliedAt,
        decided_at: decidedAt,
        decided_by_id: event.owner,
      });
      assignments.push({
        ...common,
        user_id,
        status: 'active',
        created_at: decidedAt,
      });
    }
    applications.push({
      ...common,
      user_id: participant(accepted),
      state: pending,
      message: 'Je suis disponible sur ce créneau.',
      created_at: decidedAt,
      waitlisted_at: pending === 'waitlisted' ? decidedAt : null,
    });
  }
  await tx.user_apply_task.createMany({ data: applications });
  await tx.task_assign.createMany({ data: assignments });

  const [first] = assignments;
  const replyAt = new Date(decidedAt.getTime() + 10 * MINUTE);
  await tx.chat_room.update({
    where: { id: event.room },
    data: {
      last_message_at: replyAt,
      messages: {
        create: [
          {
            author_id: event.owner,
            author_role: 'principal',
            body: 'Merci pour vos inscriptions ! Le matériel sera prêt à l’accueil.',
            created_at: decidedAt,
          },
          {
            author_id: first.user_id,
            author_role: 'volunteer',
            body: 'Parfait, je passerai à l’accueil avant mon créneau.',
            created_at: replyAt,
          },
        ],
      },
    },
  });
}
