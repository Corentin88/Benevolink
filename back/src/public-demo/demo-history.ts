import type { Prisma } from 'prisma/generated/prisma/client';
import type { BadgeService } from 'src/badge/badge.service';
import type { KarmaService } from 'src/karma/karma.service';
import { notify } from 'src/notification/notify';
import { windowBounds } from 'src/review/review-rules';

interface HistoryEvent {
  id: number;
  owner: number;
  organization: number;
  task: number;
  slot: number;
  published: Date;
  end: Date;
}

export async function createDemoHistory(
  tx: Prisma.TransactionClient,
  event: HistoryEvent,
  volunteer: number,
  karma: KarmaService,
  badges: BadgeService,
) {
  await karma.lockVolunteer(tx, volunteer);
  const application = await tx.user_apply_task.create({
    data: {
      task_id: event.task,
      slot_id: event.slot,
      active_slot_id: event.slot,
      user_id: volunteer,
      state: 'accept',
      slot_task: [],
      created_at: event.published,
      decided_at: event.published,
      decided_by_id: event.owner,
      message: 'Je peux aider sur ce créneau de démonstration.',
    },
  });
  const assignment = await tx.task_assign.create({
    data: {
      task_id: event.task,
      slot_id: event.slot,
      active_slot_id: event.slot,
      user_id: volunteer,
      slot_task: [],
      created_at: event.published,
      status: 'completed',
    },
  });
  await notify(tx, [
    {
      userId: volunteer,
      kind: 'application_accepted',
      title: 'Candidature acceptée',
      body: 'Votre candidature à cette mission fictive a été acceptée.',
      link: `/event/${event.id}`,
      resourceType: 'application',
      resourceId: application.id,
      eventId: event.id,
      dedupeKey: `demo:application:${application.id}`,
      email: false,
    },
  ]);
  const attendance = await tx.attendance_record.create({
    data: {
      assignment_id: assignment.id,
      active_assignment_id: assignment.id,
      outcome: 'present',
      recorded_by_id: event.owner,
      recorded_at: event.end,
    },
  });
  await tx.karma_event.create({
    data: {
      user_id: volunteer,
      slot_id: event.slot,
      assignment_id: assignment.id,
      attendance_id: attendance.id,
      kind: 'participation',
      status: 'confirmed',
      decided_by_id: event.owner,
      decided_at: event.end,
      created_at: event.end,
    },
  });
  await karma.reconcileVolunteer(tx, volunteer, event.id);
  await badges.reconcileVolunteerEvent(tx, volunteer, event.id, {
    now: event.end,
    silent: true,
  });
  await karma.requestOrganizationSync(tx, event.id);

  const publication = new Date(event.end.getTime() + 60_000);
  await tx.review_window.create({
    data: {
      event_id: event.id,
      organization_id: event.organization,
      volunteer_id: volunteer,
      ...windowBounds(event.end, event.end),
      revealed_at: publication,
      reviews: {
        create: (
          [
            {
              direction: 'organization_review',
              author_id: volunteer,
              comment:
                'Une équipe accueillante et des consignes faciles à suivre.',
            },
            {
              direction: 'volunteer_review',
              author_id: event.owner,
              comment: 'Une participation ponctuelle et attentive.',
            },
          ] as const
        ).map(({ direction, ...review }) => {
          const entry = {
            ...review,
            criterion_1: 5,
            criterion_2: 4,
            criterion_3: 5,
          };
          return {
            ...entry,
            direction,
            organization_id: event.organization,
            volunteer_id: volunteer,
            status: 'published',
            submitted_at: publication,
            updated_at: publication,
            published_at: publication,
            revisions: { create: { ...entry, created_at: publication } },
          };
        }),
      },
    },
  });
}
