/**
 * Lot 8 — mesure de performance (lancée seulement avec DISCOVERY_PERF=1, base benevolink_test) :
 * 3 000 événements publiés, 6 000 créneaux, adresses réparties sur la France. Mesure recherche
 * texte, géographique (rectangle + distance), filtres de créneau, carte et accueil. Données
 * créées puis supprimées par la suite.
 */
import { Test } from '@nestjs/testing';
import { PrismaService } from 'prisma/prisma.service';
import {
  event_status,
  task_status,
  task_type,
  user_role,
} from 'prisma/generated/prisma/enums';
import { ResourceAccessService } from 'src/auth/access/resource-access.service';
import { ReviewQueryService } from 'src/review/review-query.service';
import { CandidateLoader } from './candidate-loader.service';
import { DiscoveryService } from './discovery.service';
import { HomeService } from './home.service';
import { PersonalProfileService } from './personal-profile.service';
import { VocabularyService } from './vocabulary.service';

const RUN = process.env.DISCOVERY_PERF === '1';
const N = Number(process.env.DISCOVERY_PERF_EVENTS ?? 3000);
const MAIL = `perf.l8.${Date.now()}@test.fr`;
const WORDS = [
  'festival',
  'collecte',
  'marathon',
  'brocante',
  'concert',
  'nettoyage',
  'forum',
  'repas',
];

(RUN ? describe : describe.skip)('Lot 8 — performances de la recherche', () => {
  let prisma: PrismaService;
  let discovery: DiscoveryService;
  let home: HomeService;
  let loader: CandidateLoader;
  let userId: number;
  let orgId: number;
  const results: Record<string, number> = {};

  const time = async (label: string, fn: () => Promise<unknown>, runs = 5) => {
    await fn(); // échauffement
    const t: number[] = [];
    for (let i = 0; i < runs; i++) {
      const s = performance.now();
      await fn();
      t.push(performance.now() - s);
    }
    t.sort((a, b) => a - b);
    results[label] = Math.round(t[Math.floor(runs / 2)]);
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        PrismaService,
        ResourceAccessService,
        CandidateLoader,
        VocabularyService,
        PersonalProfileService,
        DiscoveryService,
        HomeService,
        {
          provide: ReviewQueryService,
          useValue: { volunteerToDoCount: () => Promise.resolve(0) },
        },
      ],
    }).compile();
    prisma = moduleRef.get(PrismaService);
    discovery = moduleRef.get(DiscoveryService);
    home = moduleRef.get(HomeService);
    loader = moduleRef.get(CandidateLoader);
    userId = (
      await prisma.user.create({
        data: { mail: MAIL, password: 'x', role: user_role.volunteer },
      })
    ).id;
    const addr = await prisma.address.create({
      data: { city: 'Metz', postal_code: '57000', country: 'France' },
    });
    orgId = (
      await prisma.organization.create({
        data: {
          name: 'Perf l8',
          description: 'x',
          user_id: userId,
          address_id: addr.id,
        },
      })
    ).id;
    const now = Date.now();
    const t0 = performance.now();
    const step = (l: string) =>
      console.log(`${l} : ${Math.round(performance.now() - t0)} ms`);
    // Adresses aléatoires (déterministes) en France métropolitaine
    let seed = 42;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const before =
      (await prisma.address.aggregate({ _max: { id: true } }))._max.id ?? 0;
    await prisma.address.createMany({
      data: Array.from({ length: N }, (_, i) => ({
        city: `Ville${i % 400}`,
        postal_code: String(10000 + (i % 400)),
        country: 'France',
        latitude: 43 + rnd() * 7,
        longitude: -1 + rnd() * 8,
      })),
    });
    step('const addresses = aw');
    const addresses = await prisma.address.findMany({
      where: { id: { gt: before } },
      select: { id: true },
      orderBy: { id: 'asc' },
      take: N,
    });
    await prisma.event.createMany({
      data: addresses.map((a, i) => ({
        name: `${WORDS[i % WORDS.length]} perf ${i}`,
        description: 'Événement de mesure de performance',
        status: event_status.published,
        published_at: new Date(now - (i % 30) * 86_400_000),
        start: new Date(now + ((i % 60) + 1) * 86_400_000),
        end: new Date(now + ((i % 60) + 2) * 86_400_000),
        address_id: a.id,
        organization_id: orgId,
      })),
    });
    step('const events = await');
    const events = await prisma.event.findMany({
      where: { organization_id: orgId },
      select: { id: true, start: true },
    });
    await prisma.task.createMany({
      data: events.map((e) => ({
        name: 'Accueil et logistique',
        description: 'Mission',
        status: task_status.in_progress,
        type: task_type.during,
        number_of_volunteer: 4,
        start: e.start!,
        end: new Date(e.start!.getTime() + 8 * 3_600_000),
        event_id: e.id,
        slot_task: [],
      })),
    });
    step('const tasks = await');
    const tasks = await prisma.task.findMany({
      where: { event_id: { in: events.map((e) => e.id) } },
      select: { id: true, start: true },
    });
    const slotRows = tasks.flatMap((t) => [
      {
        task_id: t.id,
        start: t.start,
        end: new Date(t.start.getTime() + 3 * 3_600_000),
        capacity: 2,
      },
      {
        task_id: t.id,
        start: new Date(t.start.getTime() + 4 * 3_600_000),
        end: new Date(t.start.getTime() + 8 * 3_600_000),
        capacity: 2,
      },
    ]);
    // Insertion par lots de 1 000 lignes
    for (let i = 0; i < slotRows.length; i += 1000)
      await prisma.task_slot.createMany({ data: slotRows.slice(i, i + 1000) });
    step('loader.invalidateAll');
    loader.invalidateAll();
  }, 900_000);

  afterAll(async () => {
    const events = await prisma.event.findMany({
      where: { organization_id: orgId },
      select: { id: true, address_id: true },
    });
    const ids = events.map((e) => e.id);
    await prisma.task_slot.deleteMany({
      where: { task: { event_id: { in: ids } } },
    });
    await prisma.task.deleteMany({ where: { event_id: { in: ids } } });
    await prisma.event.deleteMany({ where: { id: { in: ids } } });
    const org = await prisma.organization.findUniqueOrThrow({
      where: { id: orgId },
    });
    await prisma.organization.delete({ where: { id: orgId } });
    await prisma.address.deleteMany({
      where: {
        id: { in: [...events.map((e) => e.address_id), org.address_id] },
      },
    });
    await prisma.user.delete({ where: { id: userId } });
    console.log(
      `Mesures (médiane de 5, ms, ${N} événements) :\n${JSON.stringify(results, null, 2)}`,
    );
    await prisma.$disconnect();
  }, 900_000);

  it('mesures', async () => {
    await time('recherche sans critère (page 1)', () =>
      discovery.search({}, null),
    );
    await time('texte « festival »', () =>
      discovery.search({ q: 'festival' }, null),
    );
    await time('texte avec faute « festvial »', () =>
      discovery.search({ q: 'festvial' }, null),
    );
    await time('rayon 20 km autour de Metz', () =>
      discovery.search(
        { lat: 49.12, lng: 6.18, radius: 20, sort: 'distance' },
        null,
      ),
    );
    await time('rayon 100 km + créneau du matin disponible', () =>
      discovery.search(
        {
          lat: 48.85,
          lng: 2.35,
          radius: 100,
          timeOfDay: 'morning',
          availability: 'available',
        },
        null,
      ),
    );
    await time('missions, période semaine', () =>
      discovery.search({ mode: 'missions', period: 'week' }, null),
    );
    await time('carte France entière (zoom 5)', () =>
      discovery.map({ zoom: 5 }, null),
    );
    await time('suggestions « fes »', () => discovery.suggest('fes'));
    loader.invalidateAll();
    await time(
      'accueil visiteur (cache 60 s froid)',
      async () => {
        loader.invalidateAll();
        await home.home({}, null);
      },
      3,
    );
    await time('accueil visiteur (cache chaud)', () => home.home({}, null));
    const all = await discovery.search({ limit: 50 }, null);
    expect(all.total).toBeGreaterThanOrEqual(N);
  }, 900_000);
});
