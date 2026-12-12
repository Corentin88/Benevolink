/**
 * Événements, missions et créneaux. Écriture des mêmes lignes que `EventService.create` /
 * `TaskService.createTask` (brouillon, historique, salon, domaines, catégorie, compétences) ;
 * les événements à venir sont PUBLIÉS par le service réel (`EventService.publish` : contrôles de
 * publication, notification des abonnés). Événements passés ou en cours : publiés « à l'époque »
 * (historique daté), le cycle de vie réel les fait ensuite passer en cours / terminés.
 */
import type { Prisma } from 'prisma/generated/prisma/client';
import { EventService } from 'src/event/event.service';
import { CITIES } from './seed-data';
import {
  EVENT_TITLES,
  TASKS_BY_DOMAIN,
  type TaskTemplate,
} from './seed-data-missions';
import { plan, type EventSpec } from './seed-event-plan';
import type {
  EventKind,
  SeedContext,
  SeedEvent,
  SeedSlot,
} from './seed-context';

interface SlotPlan {
  start: Date;
  end: Date;
  capacity: number;
}

/** Créneaux d'une mission selon sa phase : avant (installation), pendant (relais), après. */
function slotPlans(
  ctx: SeedContext,
  spec: EventSpec,
  type: 'before' | 'during' | 'after',
): SlotPlan[] {
  const { rng } = ctx;
  const cap = () =>
    spec.small ? rng.int(1, 2) : rng.pick([2, 3, 4, 5, 6, 8, 10, 12, 20]);
  const H = ctx.hours(1);
  if (type === 'before')
    return [
      {
        start: new Date(spec.start.getTime() - 2 * H),
        end: spec.start,
        capacity: cap(),
      },
    ];
  if (type === 'after')
    return [
      {
        start: spec.end,
        end: new Date(spec.end.getTime() + 2 * H),
        capacity: cap(),
      },
    ];
  const total = spec.end.getTime() - spec.start.getTime();
  // Événement de plusieurs jours : un créneau par jour (10 h maximum)
  if (total > ctx.hours(20)) {
    const out: SlotPlan[] = [];
    for (
      let t = spec.start.getTime();
      t < spec.end.getTime();
      t += ctx.days(1)
    ) {
      const end = Math.min(t + ctx.hours(10), spec.end.getTime());
      out.push({ start: new Date(t), end: new Date(end), capacity: cap() });
    }
    return out;
  }
  const parts = total >= ctx.hours(5) ? rng.int(2, 3) : rng.int(1, 2);
  const step = Math.floor(total / parts / (15 * 60_000)) * 15 * 60_000;
  return Array.from({ length: parts }, (_, i) => ({
    start: new Date(spec.start.getTime() + i * step),
    end:
      i === parts - 1
        ? spec.end
        : new Date(spec.start.getTime() + (i + 1) * step),
    capacity: cap(),
  }));
}

const PRACTICAL = [
  { meal: true, drinks: true, parking: true },
  {
    drinks: true,
    accessible: true,
    dressCode: 'Tenue confortable, chaussures fermées',
  },
  { training: true, equipment: true },
  { transport: true, expenses: true, minAge: 16 },
  null,
];

async function createEvent(
  ctx: SeedContext,
  spec: EventSpec,
): Promise<SeedEvent> {
  const { rng } = ctx;
  const org = ctx.org(spec.org);
  const orgRow = await ctx.db.organization.findUniqueOrThrow({
    where: { id: org.id },
    select: { domain_organization: { select: { domain_name: true } } },
  });
  const domains = orgRow.domain_organization.map((d) => d.domain_name);
  const primary = domains[0] ?? 'Social';
  const creator =
    spec.byManager && org.managerIds.length ? org.managerIds[0] : org.ownerId;
  const city = rng.chance(0.75)
    ? (CITIES.find((c) => c.city === org.city) ?? rng.pick(CITIES))
    : rng.pick(CITIES);
  const title =
    spec.title ??
    `${rng.pick(EVENT_TITLES[primary] ?? ['Journée solidaire'])} — ${city.city}`;
  const createdAt = new Date(
    Math.min(
      spec.start.getTime() - ctx.days(rng.int(15, 40)),
      ctx.now.getTime() - ctx.days(1),
    ),
  );
  const practical = rng.pick(PRACTICAL);

  const event = await ctx.db.event.create({
    data: {
      name: title.slice(0, 100),
      description: `${title}. ${org.name} recherche des bénévoles pour cette journée : accueil chaleureux, consignes claires et une équipe soudée. Merci de prévenir en cas d’empêchement.`,
      start: spec.start,
      end: spec.end,
      status: 'draft',
      created_at: createdAt,
      principal_organizer_id: creator,
      organization: { connect: { id: org.id } },
      practical_info: practical ?? undefined,
      chat_room: { create: { created_at: createdAt } },
      address: {
        create: {
          num: String(rng.int(1, 120)),
          street: rng.pick(city.streets),
          city: city.city,
          postal_code: city.postal,
          country: 'France',
          latitude: spec.offMap ? null : city.lat + (rng.next() - 0.5) * 0.04,
          longitude: spec.offMap ? null : city.lng + (rng.next() - 0.5) * 0.04,
        },
      },
      event_domain: {
        create: rng
          .sample(domains, rng.int(1, domains.length))
          .map((domain_name) => ({ domain_name })),
      },
      status_history: {
        create: {
          to_status: 'draft',
          user_id: creator,
          reason: 'Création du brouillon',
          created_at: createdAt,
        },
      },
    },
    select: { id: true, chat_room: { select: { id: true } } },
  });

  const slots: SeedSlot[] = [];
  if (!spec.empty) {
    const templates = rng.sample(
      TASKS_BY_DOMAIN[primary] ?? TASKS_BY_DOMAIN.Social,
      spec.tasks,
    );
    const types: ('before' | 'during' | 'after')[] = templates.map(
      () => 'during',
    );
    if (spec.before && types.length > 1) types[0] = 'before';
    if (spec.after && types.length > 2) types[types.length - 1] = 'after';
    for (const [i, tpl] of templates.entries())
      slots.push(
        ...(await createTask(
          ctx,
          event.id,
          spec,
          tpl,
          types[i],
          createdAt,
          i,
          city,
        )),
      );
  }
  const seedEvent: SeedEvent = {
    id: event.id,
    key: spec.key,
    name: title,
    orgId: org.id,
    principalId: creator,
    kind: spec.kind,
    start: spec.start,
    end: spec.end,
    slots,
    roomId: event.chat_room!.id,
  };
  ctx.events.push(seedEvent);
  return seedEvent;
}

async function createTask(
  ctx: SeedContext,
  eventId: number,
  spec: EventSpec,
  tpl: TaskTemplate,
  type: 'before' | 'during' | 'after',
  createdAt: Date,
  index: number,
  eventCity: (typeof CITIES)[number],
): Promise<SeedSlot[]> {
  const plans = slotPlans(ctx, spec, type);
  const start = new Date(Math.min(...plans.map((p) => p.start.getTime())));
  const end = new Date(Math.max(...plans.map((p) => p.end.getTime())));
  // Adresse spécifique = autre lieu de la MÊME ville que l'événement (jamais une ville tirée au
  // hasard : une mission d'un événement d'Annecy n'apparaît pas à Paris sur la carte)
  const city = eventCity;
  // Une mission sur douze se déroule à une adresse spécifique (lot 8)
  const specific: Prisma.addressCreateWithoutTaskInput | null =
    index === 1 && ctx.rng.chance(0.15)
      ? {
          street: city.streets[0],
          num: '2',
          city: city.city,
          postal_code: city.postal,
          country: 'France',
          latitude: city.lat + 0.006,
          longitude: city.lng + 0.006,
        }
      : null;
  const task = await ctx.db.task.create({
    data: {
      event_id: eventId,
      name: tpl.name,
      description: tpl.description,
      type,
      status: 'in_progress',
      start,
      end,
      number_of_volunteer: plans.reduce((s, p) => s + p.capacity, 0),
      slot_task: [],
      created_at: createdAt,
      practical_info:
        index === 0 && ctx.rng.chance(0.3)
          ? { meal: true, equipment: true }
          : undefined,
      address_id: specific
        ? (
            await ctx.db.address.create({
              data: specific,
              select: { id: true },
            })
          ).id
        : null,
      slots: { create: plans.map((p) => ({ ...p, created_at: createdAt })) },
      task_skill: { create: tpl.skills.map((skill_name) => ({ skill_name })) },
      task_skill_category: { create: [{ skill_CATEGORY_NAME: tpl.category }] },
    },
    select: {
      id: true,
      slots: {
        select: { id: true, start: true, end: true, capacity: true },
        orderBy: { start: 'asc' },
      },
    },
  });
  return task.slots.map((s) => ({ ...s, taskId: task.id }));
}

/** Publication : service réel pour l'avenir, historique daté pour le passé et le jour même. */
async function publish(ctx: SeedContext, e: SeedEvent) {
  if (e.kind === 'draft') return;
  if (e.start.getTime() > ctx.now.getTime()) {
    const done = await ctx.attempt(`publication ${e.key}`, () =>
      ctx.get(EventService).publish(e.id, ctx.auth(e.principalId)),
    );
    if (done) return;
  }
  const publishedAt = new Date(
    Math.min(e.start.getTime() - ctx.days(10), ctx.now.getTime() - ctx.days(1)),
  );
  await ctx.prisma.event.update({
    where: { id: e.id },
    data: { status: 'published', published_at: publishedAt },
  });
  await ctx.prisma.event_status_history.create({
    data: {
      event_id: e.id,
      from_status: 'draft',
      to_status: 'published',
      user_id: e.principalId,
      reason: 'Publication',
      created_at: publishedAt,
    },
  });
}

export async function seedEvents(ctx: SeedContext) {
  const specs = plan(ctx);
  // Création en un lot transactionnel (écritures directes seulement)
  await ctx.batch(async () => {
    for (const spec of specs) await createEvent(ctx, spec);
  });
  for (const e of ctx.events) await publish(ctx, e);
  ctx.note(
    'Événements',
    `${ctx.events.length} événements planifiés (passés, en cours, urgents, complets, à venir, lointains, annulés, brouillons).`,
  );
}

/** Événements d'un type (ordre de création). */
export function eventsOf(ctx: SeedContext, ...kinds: EventKind[]) {
  return ctx.events.filter((e) => kinds.includes(e.kind));
}
