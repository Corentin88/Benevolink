import type { Prisma } from 'prisma/generated/prisma/client';
import { task_slot_status } from 'prisma/generated/prisma/enums';
import { liveSlots } from 'src/event/event-rules';

type Tx = Prisma.TransactionClient;

/** Période et nombre de bénévoles d'une tâche, dérivés de ses créneaux non annulés. */
export function deriveTaskPeriod(
  slots: {
    start: Date;
    end: Date;
    capacity: number;
    status: task_slot_status;
  }[],
) {
  const live = liveSlots(slots);
  if (live.length === 0) return { start: null, end: null, capacity: 0 };
  return {
    start: new Date(Math.min(...live.map((s) => s.start.getTime()))),
    end: new Date(Math.max(...live.map((s) => s.end.getTime()))),
    capacity: live.reduce((sum, s) => sum + s.capacity, 0),
  };
}

/** Recalcule la tâche après modification de ses créneaux et incrémente sa version. */
export async function refreshTaskDerived(tx: Tx, taskId: number) {
  const slots = await tx.task_slot.findMany({
    where: { task_id: taskId },
    select: { start: true, end: true, capacity: true, status: true },
  });
  const derived = deriveTaskPeriod(slots);
  await tx.task.update({
    where: { id: taskId },
    data: {
      // Sans créneau actif, la période précédente est conservée (historique)
      start: derived.start ?? undefined,
      end: derived.end ?? undefined,
      number_of_volunteer: derived.capacity,
      version: { increment: 1 },
    },
  });
}
