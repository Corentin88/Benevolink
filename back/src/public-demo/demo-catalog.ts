import type { Prisma } from 'prisma/generated/prisma/client';
import type { PrismaService } from 'prisma/prisma.service';
import { ResourceAccessService } from 'src/auth/access/resource-access.service';
import { hashSecret } from 'src/auth/password';
import { BadgeService } from 'src/badge/badge.service';
import { catalogSeeds } from 'src/badge/badge-rules';
import { localDayStart } from 'src/discovery/discovery-rules';
import { collectPublishIssues, timeBasedStatus } from 'src/event/event-rules';
import { KarmaService } from 'src/karma/karma.service';
import { CITIES } from 'src/seed/seed-data';
import { EVENT_TITLES, TASKS_BY_DOMAIN } from 'src/seed/seed-data-missions';
import { ORGS } from 'src/seed/seed-data-orgs';
import { ensureMissionCategories } from 'src/skill_category/mission-categories';
import { randomBytes } from 'node:crypto';
import { DEMO_MAIL_DOMAIN } from './demo-address';
import {
  DEMO_WINDOW_DAYS,
  futureDemoDates,
  initialDemoDates,
  type DemoDate,
} from './demo-calendar';
import { createDemoHistory } from './demo-history';
import { seedDemoRecruitment } from './demo-recruitment';
import { assertDemoStorage, DemoImages } from './demo-images';
import { CommandError, lockPrivateCommands } from './private-command';

type Tx = Prisma.TransactionClient;
const ORGANIZATIONS = ORGS.slice(0, 8);
const VOLUNTEERS = [
  'alex.brun',
  'charlie.morel',
  'lou.perrin',
  'jade.mercier',
  'noe.colin',
  'lina.girard',
  'emile.faure',
  'iris.roussel',
];
const ACCOUNT_KEYS = [
  ...new Set([...ORGANIZATIONS.map((org) => org.owner), ...VOLUNTEERS]),
];
const HOUR = 3_600_000;
const OLD_FICTION_NOTICE =
  'Événement fictif du portfolio Bénévolink. Aucune activité réelle ni inscription.';
const FICTION_NOTICE =
  'Événement fictif du portfolio Bénévolink. Les candidatures sont simulées, sans engagement de bénévolat.';

function demoAddress(cityIndex: number) {
  const city = CITIES[cityIndex];
  return {
    street: 'Lieu fictif de démonstration',
    city: city.city,
    postal_code: city.postal,
    country: 'France',
    latitude: city.lat,
    longitude: city.lng,
  };
}

async function initializeAccounts(tx: Tx, keys = ACCOUNT_KEYS) {
  const known = await tx.user.findMany({
    where: { demo_key: { in: keys } },
    select: { id: true, demo_key: true, role: true, deleted_at: true },
  });
  if (known.some(({ role, deleted_at }) => role !== 'volunteer' || deleted_at))
    throw new CommandError(
      'Un compte fictif a été supprimé ou son rôle a changé.',
    );
  const accounts = new Map(known.map(({ demo_key, id }) => [demo_key!, id]));
  const missing = keys.filter((key) => !accounts.has(key));
  if (!missing.length) return accounts;
  const hash = await hashSecret(randomBytes(48).toString('base64url'));
  for (const key of missing) {
    const [first, last] = key.split('.');
    const title = (name: string) => name[0].toUpperCase() + name.slice(1);
    const account = await tx.user.create({
      select: { id: true },
      data: {
        demo_key: key,
        mail: `${key}@${DEMO_MAIL_DOMAIN}`,
        password: hash,
        role: 'volunteer',
        profil: {
          create: {
            first_name: title(first),
            last_name: title(last),
            description: 'Profil fictif Bénévolink.',
          },
        },
      },
    });
    accounts.set(key, account.id);
  }
  return accounts;
}

async function initializeOrganizations(
  tx: Tx,
  accounts: Map<string, number>,
  images: DemoImages,
) {
  const domains = [...new Set(ORGANIZATIONS.flatMap((org) => org.domains))];
  await tx.domain.createMany({
    data: domains.map((name) => ({ name })),
    skipDuplicates: true,
  });
  await ensureMissionCategories(tx);
  for (const [series, org] of ORGANIZATIONS.entries()) {
    const owner = accounts.get(org.owner)!;
    const { id, user_id } = await tx.organization.upsert({
      where: { demo_key: org.key },
      update: {},
      create: {
        demo_key: org.key,
        name: org.name,
        description: `Association fictive du portfolio Bénévolink. ${org.description}`,
        user: { connect: { id: owner } },
        address: { create: demoAddress(org.city) },
        domain_organization: {
          create: org.domains.map((domain_name) => ({ domain_name })),
        },
      },
    });
    if (user_id !== owner)
      throw new CommandError(
        'La propriété d’une association fictive a changé.',
      );
    await images.organization(tx, id, owner, series);
  }
}

async function createEvent(
  tx: Tx,
  date: DemoDate,
  org: { id: number; user_id: number; demo_key: string | null },
  categories: Set<string>,
  now: Date,
) {
  const spec = ORGANIZATIONS.find(({ key }) => key === org.demo_key)!;
  const domain = spec.domains[0];
  const titles = EVENT_TITLES[domain] ?? EVENT_TITLES.Social;
  const title = titles[date.series % titles.length];
  const name = `${title} — ${CITIES[spec.city].city}`.slice(0, 100);
  const description = `${FICTION_NOTICE} ${spec.description}`;
  const address = demoAddress(spec.city);
  const templates = TASKS_BY_DOMAIN[domain] ?? TASKS_BY_DOMAIN.Social;
  const tasks = [0, 1].map((i) => {
    const template = templates[(date.series + i) % templates.length];
    const start = new Date(date.start.getTime() + i * 2 * HOUR);
    const end = new Date(start.getTime() + 2 * HOUR);
    return {
      name: template.name,
      description: template.description,
      type: 'during' as const,
      slot: {
        start,
        end,
        capacity: 4 + ((date.series + i) % 4),
        status: 'open' as const,
      },
      category: categories.has(template.category)
        ? template.category
        : 'Logistique',
    };
  });
  const issues = collectPublishIssues(
    {
      name,
      description,
      address,
      start: date.start,
      end: date.end,
      task: tasks.map((task) => ({
        ...task,
        slots: [task.slot],
        _count: { task_skill_category: Number(categories.has(task.category)) },
      })),
    },
    now,
    { requireCategory: true, requireFuture: date.key.startsWith('calendar-') },
  );
  if (issues.length)
    throw new CommandError(
      `Événement fictif invalide (${date.key}). ${issues.join(' ')}`,
    );

  const published = new Date(
    Math.min(now.getTime() - HOUR, date.start.getTime() - 24 * HOUR),
  );
  const created = new Date(published.getTime() - HOUR);
  const status = timeBasedStatus('published', date.start, date.end, now);
  const history: Prisma.event_status_historyCreateWithoutEventInput[] = [
    {
      to_status: 'draft',
      created_at: created,
      reason: 'Création fictive',
      user: { connect: { id: org.user_id } },
    },
    {
      from_status: 'draft',
      to_status: 'published',
      created_at: published,
      reason: 'Publication fictive',
      user: { connect: { id: org.user_id } },
    },
  ];
  if (status !== 'published')
    history.push({
      from_status: 'published',
      to_status: 'in_progress',
      created_at: date.start,
      reason: 'Début de l’événement',
    });
  if (status === 'end')
    history.push({
      from_status: 'in_progress',
      to_status: 'end',
      created_at: date.end,
      reason: 'Fin de l’événement',
    });

  const event = await tx.event.create({
    data: {
      name,
      description,
      status,
      demo_key: date.key,
      organization: { connect: { id: org.id } },
      address: { create: address },
      principal_organizer_id: org.user_id,
      start: date.start,
      end: date.end,
      created_at: created,
      published_at: published,
      closed_at: status === 'end' ? date.end : null,
      status_history: { create: history },
      chat_room: { create: { created_at: created } },
      event_domain: {
        create: spec.domains.map((domain_name) => ({ domain_name })),
      },
      task: {
        create: tasks.map((task) => ({
          name: task.name,
          description: task.description,
          type: task.type,
          status: 'in_progress',
          number_of_volunteer: task.slot.capacity,
          start: task.slot.start,
          end: task.slot.end,
          slot_task: [],
          created_at: created,
          slots: { create: { ...task.slot, created_at: created } },
          task_skill_category: {
            create: { skill_CATEGORY_NAME: task.category },
          },
        })),
      },
    },
    select: {
      id: true,
      chat_room: { select: { id: true } },
      task: {
        orderBy: { start: 'asc' },
        select: { id: true, slots: { select: { id: true, capacity: true } } },
      },
    },
  });
  return {
    id: event.id,
    owner: org.user_id,
    organization: org.id,
    room: event.chat_room!.id,
    slots: event.task.flatMap((task) =>
      task.slots.map((slot) => ({
        ...slot,
        task: task.id,
      })),
    ),
    published,
    end: date.end,
    past: status === 'end',
  };
}

export async function maintainDemoCatalog(
  prisma: PrismaService,
  options: { initialize: boolean; apply: boolean; now?: Date },
) {
  const { initialize, apply } = options;
  if (apply) await assertDemoStorage();
  const images = new DemoImages(prisma);
  const karma = new KarmaService(prisma, new ResourceAccessService(prisma));
  const badges = new BadgeService(prisma, karma);

  return prisma.$transaction(
    async (tx) => {
      if (apply) await lockPrivateCommands(tx);
      const now = options.now ?? new Date();
      const history = initialize ? initialDemoDates(now) : [];
      const existing = await tx.event.findMany({
        where: {
          demo_key: { not: null },
          OR: [
            { demo_key: { in: history.map(({ key }) => key) } },
            {
              start: {
                gte: localDayStart(now),
                lt: localDayStart(now, DEMO_WINDOW_DAYS),
              },
            },
          ],
        },
        select: {
          demo_key: true,
          start: true,
          status: true,
          organization: { select: { status: true } },
        },
      });
      const taken = new Set(existing.map((event) => event.demo_key!));
      const upcoming = existing.filter(
        (event) =>
          event.status === 'published' &&
          event.start &&
          event.start > now &&
          event.organization?.status === 'active',
      ).length;
      const pastAndPresent = history.filter(({ key }) => !taken.has(key));
      const future = futureDemoDates(now, taken, upcoming);
      const summary = {
        upcoming,
        historicalAndCurrentPlanned: pastAndPresent.length,
        upcomingPlanned: future.length,
        upcomingDates: future.map(({ start }) => start.toISOString()),
      };

      const accounts =
        initialize && apply ? await initializeAccounts(tx) : null;
      if (accounts) await initializeOrganizations(tx, accounts, images);
      const organizations = await tx.organization.findMany({
        where: {
          demo_key: { in: ORGANIZATIONS.map(({ key }) => key) },
          status: 'active',
          user: {
            demo_key: { in: ACCOUNT_KEYS },
            role: 'volunteer',
            deleted_at: null,
          },
        },
        orderBy: { demo_key: 'asc' },
        select: { id: true, user_id: true, demo_key: true },
      });
      if (!initialize && !organizations.length)
        throw new CommandError(
          'Initialisez d’abord les associations fictives actives.',
        );
      // Le premier catalogue livrait les dates futures sans candidatures et avec tous les
      // créneaux fermés. Une fois enrichies, elles sortent de cette sélection.
      const legacy = await tx.event.findMany({
        where: {
          demo_key: { startsWith: 'calendar-' },
          description: { startsWith: OLD_FICTION_NOTICE },
          status: 'published',
          start: { gt: now, lt: localDayStart(now, DEMO_WINDOW_DAYS) },
          published_at: { lte: new Date(now.getTime() - HOUR) },
          organization_id: { in: organizations.map(({ id }) => id) },
          chat_room: { is: { messages: { none: {} } } },
          task: {
            some: {},
            every: {
              slots: {
                some: {},
                every: {
                  status: 'closed',
                  capacity: { gte: 2, lt: VOLUNTEERS.length },
                  user_apply_task: { none: {} },
                  task_assign: { none: {} },
                },
              },
            },
          },
        },
        orderBy: { start: 'asc' },
        select: {
          id: true,
          description: true,
          organization_id: true,
          published_at: true,
          chat_room: { select: { id: true } },
          task: {
            orderBy: { start: 'asc' },
            select: {
              id: true,
              slots: { select: { id: true, capacity: true } },
            },
          },
        },
      });
      const result = { ...summary, upcomingToEnrich: legacy.length };
      if (!apply) return result;
      if (!organizations.length)
        throw new CommandError('Aucune association fictive active disponible.');
      if (!pastAndPresent.length && !future.length && !legacy.length)
        return result;
      const volunteers = accounts ?? (await initializeAccounts(tx, VOLUNTEERS));
      const volunteerIds = VOLUNTEERS.map((key) => volunteers.get(key)!);

      for (const [index, e] of legacy.entries()) {
        const owner = organizations.find(
          ({ id }) => id === e.organization_id,
        )!.user_id;
        const slots = e.task.flatMap((task) =>
          task.slots.map((slot) => ({ ...slot, task: task.id })),
        );
        await tx.task_slot.updateMany({
          where: { id: { in: slots.map(({ id }) => id) } },
          data: { status: 'open', version: { increment: 1 } },
        });
        await tx.event.update({
          where: { id: e.id },
          data: {
            description:
              FICTION_NOTICE + e.description!.slice(OLD_FICTION_NOTICE.length),
          },
        });
        await seedDemoRecruitment(
          tx,
          { owner, slots, room: e.chat_room!.id, published: e.published_at! },
          volunteerIds,
          index,
        );
      }

      const categories = new Set(
        (await tx.skill_category.findMany({ select: { name: true } })).map(
          ({ name }) => name,
        ),
      );
      if (accounts && pastAndPresent.length) {
        await tx.badge_definition.createMany({
          data: catalogSeeds(
            [...categories],
            [...new Set(ORGANIZATIONS.flatMap((org) => org.domains))],
          ),
          skipDuplicates: true,
        });
      }
      for (const date of [...pastAndPresent, ...future]) {
        const org = organizations[date.series % organizations.length];
        const event = await createEvent(tx, date, org, categories, now);
        await images.event(tx, event.id, org.user_id, date.series);
        if (event.past) {
          const first = event.slots[0];
          await createDemoHistory(
            tx,
            { ...event, task: first.task, slot: first.id },
            volunteerIds[date.series % volunteerIds.length],
            karma,
            badges,
          );
        } else {
          await seedDemoRecruitment(tx, event, volunteerIds, date.series);
        }
      }
      return result;
    },
    { timeout: 120_000 },
  );
}
