/**
 * Lot 8 — découverte (intégration, base benevolink_test) : visibilité, recherche réelle (SQL +
 * moteur : accents, fautes, même créneau, pagination), favoris et suivis (concurrence,
 * historique, confidentialité), recherches enregistrées et alertes (limite, base, déduplication,
 * place libérée), places favorites, lieux, historique, calendrier + ICS, galerie (antivirus
 * simulé, quotas, droits), accueil, géocodage en panne, effacement à la suppression du compte.
 * Aucune dépendance réseau : fournisseur et clamd simulés.
 */
import { Test } from '@nestjs/testing';
import { HttpException } from '@nestjs/common';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaService } from 'prisma/prisma.service';
import {
  assignment_status,
  event_status,
  organization_status,
  task_slot_status,
  task_status,
  task_type,
  user_apply_task_state,
  user_role,
} from 'prisma/generated/prisma/enums';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';
import { AntivirusService } from 'src/antivirus/antivirus.service';
import { ImagePipelineService } from 'src/antivirus/image-pipeline.service';
import { FileStorageService } from 'src/antivirus/file-storage.service';
import { variantKey } from 'src/antivirus/image-pipeline.service';
import { blockAt } from 'src/testing/concurrency';
import { fakeClamd } from 'src/antivirus/testing/fake-clamd';
import { png } from 'src/antivirus/testing/fixtures';
import { ReviewQueryService } from 'src/review/review-query.service';
import {
  geoProvider,
  ProviderUnavailableError,
} from 'src/utils/serviceGeoLoc/geo-provider';
import { CandidateLoader } from './candidate-loader.service';
import { anonymizeDiscovery } from './discovery-anonymize';
import { DiscoveryJobsService } from './discovery-jobs.service';
import { discoveryEmailSkip } from './discovery-outbox-check';
import { notifyFollowersOfPublication } from './discovery-notify';
import { DiscoveryService } from './discovery.service';
import { EngagementCalendarService } from './engagement-calendar.service';
import { EventMediaService } from './event-media.service';
import { FavoritesService } from './favorites.service';
import { GeoService } from './geo.service';
import { HomeService } from './home.service';
import { MeService } from './me.service';
import { PersonalProfileService } from './personal-profile.service';
import { SavedSearchService } from './saved-search.service';
import { VocabularyService } from './vocabulary.service';
import { localDayStart } from './discovery-rules';

/** Créneaux à heures LOCALES fixes : minuit (Paris) dans 2 jours + n heures */
const BASE = localDayStart(new Date(), 2).getTime();

const SUFFIX = `${Date.now()}`;
const TAG = `zorglub${SUFFIX.slice(-5)}`;
const mailOf = (n: string) => `${n}.l8.${SUFFIX}@test.fr`;
const H = 3_600_000;
const codeOf = (e: unknown) =>
  ((e as HttpException).getResponse() as { code?: string }).code;
const fail = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error('Échec attendu');
};

type Name = 'owner' | 'v1' | 'v2' | 'outsider';

describe('Lot 8 — découverte, favoris, alertes, galerie (intégration)', () => {
  let prisma: PrismaService;
  let discovery: DiscoveryService;
  let home: HomeService;
  let favorites: FavoritesService;
  let searches: SavedSearchService;
  let me: MeService;
  let calendar: EngagementCalendarService;
  let media: EventMediaService;
  let storage: FileStorageService;
  let jobs: DiscoveryJobsService;
  let geo: GeoService;
  let loader: CandidateLoader;
  let clamd: Awaited<ReturnType<typeof fakeClamd>>;
  let verdict: () => string | null = () => 'stream: OK';
  const users: Record<Name, AuthUser> = {} as never;
  let org: number;
  let suspendedOrg: number;
  let metz: number;
  let nancy: number;
  const ev: Record<string, number> = {};
  const slots: Record<string, number> = {};

  const purge = async () => {
    const ids = (
      await prisma.user.findMany({
        where: { mail: { contains: '.l8.', endsWith: '@test.fr' } },
        select: { id: true },
      })
    ).map((u) => u.id);
    const orgs = await prisma.organization.findMany({
      where: { user_id: { in: ids } },
      select: { id: true, address_id: true },
    });
    const evts = await prisma.event.findMany({
      where: { organization_id: { in: orgs.map((o) => o.id) } },
      select: { id: true, address_id: true },
    });
    const eventIds = evts.map((e) => e.id);
    const taskWhere = { task: { event_id: { in: eventIds } } };
    for (const id of ids)
      await prisma.$transaction((tx) => anonymizeDiscovery(tx, id));
    await prisma.event_media.deleteMany({
      where: { event_id: { in: eventIds } },
    });
    await prisma.notification.deleteMany({ where: { user_id: { in: ids } } });
    await prisma.waitlist_offer.deleteMany({ where: { slot: taskWhere } });
    await prisma.user_apply_task.deleteMany({ where: taskWhere });
    await prisma.task_assign.deleteMany({ where: taskWhere });
    await prisma.task_slot.deleteMany({ where: taskWhere });
    await prisma.task_skill_category.deleteMany({ where: taskWhere });
    await prisma.task.deleteMany({ where: { event_id: { in: eventIds } } });
    await prisma.event_domain.deleteMany({
      where: { event_id: { in: eventIds } },
    });
    await prisma.chat_room.deleteMany({
      where: { event_id: { in: eventIds } },
    });
    await prisma.event.deleteMany({ where: { id: { in: eventIds } } });
    await prisma.organization.deleteMany({
      where: { id: { in: orgs.map((o) => o.id) } },
    });
    await prisma.profil.deleteMany({ where: { user_id: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  };

  const makeEvent = async (
    key: string,
    p: {
      name: string;
      status?: event_status;
      org?: number;
      address?: number;
      types?: string[];
      tasks?: {
        name: string;
        category?: string;
        addressId?: number;
        slots: {
          start: number;
          hours: number;
          capacity: number;
          status?: task_slot_status;
        }[];
      }[];
    },
  ) => {
    const start = new Date(Date.now() + 24 * H);
    const e = await prisma.event.create({
      data: {
        name: p.name,
        description: 'Description de test',
        status: p.status ?? event_status.published,
        published_at: new Date(),
        start,
        end: new Date(start.getTime() + 72 * H),
        address_id: p.address ?? metz,
        organization_id: p.org ?? org,
        principal_organizer_id: users.owner.userId,
        event_domain: {
          create: (p.types ?? []).map((d) => ({ domain_name: d })),
        },
      },
    });
    ev[key] = e.id;
    for (const [ti, t] of (p.tasks ?? []).entries()) {
      const task = await prisma.task.create({
        data: {
          name: t.name,
          description: 'Mission',
          status: task_status.in_progress,
          type: task_type.during,
          number_of_volunteer: 1,
          start,
          end: new Date(start.getTime() + 72 * H),
          event_id: e.id,
          slot_task: [],
          address_id: t.addressId,
          task_skill_category: t.category
            ? { create: [{ skill_CATEGORY_NAME: t.category }] }
            : undefined,
        },
      });
      for (const [si, s] of t.slots.entries()) {
        const row = await prisma.task_slot.create({
          data: {
            task_id: task.id,
            start: new Date(BASE + s.start * H),
            end: new Date(BASE + (s.start + s.hours) * H),
            capacity: s.capacity,
            status: s.status ?? task_slot_status.open,
          },
        });
        slots[`${key}.${ti}.${si}`] = row.id;
      }
    }
    loader.invalidateAll();
    return e.id;
  };

  const ids = (items: unknown[]) =>
    (items as { id: number }[])
      .map((i) => i.id)
      .filter((id) => Object.values(ev).includes(id));
  const search = (q: Record<string, unknown>, u?: AuthUser) =>
    discovery.search(q, u?.userId ?? null);

  beforeAll(async () => {
    process.env.FILE_STORAGE_DIR = mkdtempSync(
      join(tmpdir(), 'benevolink-l8-'),
    );
    clamd = await fakeClamd(() => verdict());
    process.env.CLAMAV_HOST = '127.0.0.1';
    process.env.CLAMAV_PORT = String(clamd.port);
    process.env.CLAMAV_TIMEOUT_MS = '2000';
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
        FavoritesService,
        SavedSearchService,
        MeService,
        EngagementCalendarService,
        EventMediaService,
        DiscoveryJobsService,
        GeoService,
        AntivirusService,
        FileStorageService,
        ImagePipelineService,
      ],
    }).compile();
    prisma = moduleRef.get(PrismaService);
    discovery = moduleRef.get(DiscoveryService);
    home = moduleRef.get(HomeService);
    favorites = moduleRef.get(FavoritesService);
    searches = moduleRef.get(SavedSearchService);
    me = moduleRef.get(MeService);
    calendar = moduleRef.get(EngagementCalendarService);
    media = moduleRef.get(EventMediaService);
    storage = moduleRef.get(FileStorageService);
    jobs = moduleRef.get(DiscoveryJobsService);
    geo = moduleRef.get(GeoService);
    loader = moduleRef.get(CandidateLoader);
    await purge();
    for (const name of ['owner', 'v1', 'v2', 'outsider'] as const) {
      const u = await prisma.user.create({
        data: {
          mail: mailOf(name),
          password: 'x',
          role: user_role.volunteer,
          email_verified_at: new Date(),
        },
      });
      users[name] = {
        userId: u.id,
        role: user_role.volunteer,
        emailVerified: true,
      };
    }
    metz = (
      await prisma.address.create({
        data: {
          city: 'Metz',
          postal_code: '57000',
          country: 'France',
          latitude: 49.12,
          longitude: 6.18,
        },
      })
    ).id;
    nancy = (
      await prisma.address.create({
        data: {
          city: 'Nancy',
          postal_code: '54000',
          country: 'France',
          latitude: 48.69,
          longitude: 6.18,
        },
      })
    ).id;
    const noCoords = (
      await prisma.address.create({
        data: { city: 'Nulle-part', postal_code: '00000', country: 'France' },
      })
    ).id;
    org = (
      await prisma.organization.create({
        data: {
          name: `Asso ${TAG}`,
          description: 'x',
          user_id: users.owner.userId,
          address_id: metz,
        },
      })
    ).id;
    suspendedOrg = (
      await prisma.organization.create({
        data: {
          name: `Suspendue ${TAG}`,
          description: 'x',
          user_id: users.owner.userId,
          address_id: metz,
          status: organization_status.suspended,
        },
      })
    ).id;
    await prisma.skill_category.upsert({
      where: { name: 'Logistique' },
      create: { name: 'Logistique' },
      update: {},
    });
    await prisma.skill_category.upsert({
      where: { name: 'Buvette' },
      create: { name: 'Buvette' },
      update: {},
    });
    await prisma.domain.upsert({
      where: { name: 'Sport' },
      create: { name: 'Sport' },
      update: {},
    });

    await makeEvent('festival', {
      name: `Festival ${TAG} de la Moselle`,
      types: ['Sport'],
      tasks: [
        {
          name: 'Montage logistique',
          category: 'Logistique',
          slots: [{ start: 9, hours: 3, capacity: 2 }],
        }, // matin
        {
          name: `Buvette du soir ${TAG}`,
          category: 'Buvette',
          slots: [{ start: 19, hours: 3, capacity: 1 }],
        },
      ],
    });
    await makeEvent('nancy', {
      name: `Collecte ${TAG}`,
      tasks: [
        {
          name: 'Transport',
          addressId: nancy,
          slots: [{ start: 50, hours: 2, capacity: 1 }],
        },
      ],
    });
    await makeEvent('full', {
      name: `Complet ${TAG}`,
      tasks: [
        { name: 'Accueil', slots: [{ start: 40, hours: 2, capacity: 1 }] },
      ],
    });
    await prisma.task_assign.create({
      data: {
        task_id: (
          await prisma.task_slot.findUniqueOrThrow({
            where: { id: slots['full.0.0'] },
          })
        ).task_id,
        user_id: users.v2.userId,
        slot_id: slots['full.0.0'],
        status: assignment_status.active,
        slot_task: {},
        active_slot_id: slots['full.0.0'],
      },
    });
    await makeEvent('nocoords', {
      name: `Sans lieu ${TAG}`,
      address: noCoords,
    });
    await makeEvent('draft', {
      name: `Brouillon ${TAG}`,
      status: event_status.draft,
    });
    await makeEvent('ended', {
      name: `Terminé ${TAG}`,
      status: event_status.end,
    });
    await makeEvent('suspended', { name: `Masqué ${TAG}`, org: suspendedOrg });
  });

  afterAll(async () => {
    await purge();
    await prisma.address.deleteMany({ where: { id: { in: [metz, nancy] } } });
    await clamd.close();
    await prisma.$disconnect();
  });

  it('visibilité publique (6.1) : brouillon, terminé, association suspendue exclus ; complet visible', async () => {
    const r = await search({ q: TAG, limit: 50 });
    expect(new Set(ids(r.items))).toEqual(
      new Set([ev.festival, ev.nancy, ev.full, ev.nocoords]),
    );
    const full = (
      r.items as { id: number; full: boolean; freeSeats: number }[]
    ).find((i) => i.id === ev.full)!;
    expect(full.full).toBe(true);
    expect(full.freeSeats).toBe(0);
    await expect(discovery.preview(ev.draft, null)).rejects.toBeInstanceOf(
      HttpException,
    );
  });

  it('texte (6.3) : accents, faute de frappe corrigée, mission → événement', async () => {
    const typo = await search({ q: `festvial ${TAG}` });
    expect(ids(typo.items)).toEqual([ev.festival]);
    expect(typo.corrections).toEqual([{ from: 'festvial', to: 'festival' }]);
    expect(
      ids((await search({ q: `MOSÉLLE ${TAG}`.replace('É', 'E') })).items),
    ).toEqual([ev.festival]);
    expect(ids((await search({ q: `buvette ${TAG}` })).items)).toEqual([
      ev.festival,
    ]);
    const s = await discovery.suggest(TAG.slice(0, 6));
    expect(s.events.length + s.missions.length).toBeGreaterThan(0);
    expect(
      s.events.length +
        s.organizations.length +
        s.missions.length +
        s.terms.length,
    ).toBeLessThanOrEqual(10);
  });

  it('même créneau (6.4) et lieu réel de la mission (6.5)', async () => {
    expect(
      ids(
        (
          await search({
            q: TAG,
            categories: 'Logistique',
            timeOfDay: 'evening',
          })
        ).items,
      ),
    ).toEqual([]);
    expect(
      ids(
        (await search({ q: TAG, categories: 'Buvette', timeOfDay: 'evening' }))
          .items,
      ),
    ).toEqual([ev.festival]);
    const nearNancy = await search({
      q: TAG,
      lat: 48.69,
      lng: 6.18,
      radius: 5,
    });
    expect(ids(nearNancy.items)).toEqual([ev.nancy]);
    expect(nearNancy.unlocated).toBeGreaterThanOrEqual(1);
    const missions = await search({
      q: TAG,
      mode: 'missions',
      availability: 'available',
      limit: 50,
    });
    const slotIds = (missions.items as { slotId: number }[]).map(
      (m) => m.slotId,
    );
    expect(slotIds).toContain(slots['festival.0.0']);
    expect(slotIds).not.toContain(slots['full.0.0']);
    const map = await discovery.map({ q: TAG }, null);
    expect(
      map.points.some(
        (p) => p.kind === 'mission' && p.slotIds.includes(slots['nancy.0.0']),
      ),
    ).toBe(true);
    // Liste des points superposés : date et association sur chaque point
    for (const p of map.points) {
      expect(p.start === null || !Number.isNaN(Date.parse(p.start))).toBe(true);
      expect(p).toHaveProperty('organizationName');
    }
  });

  it('pagination stable (6.15)', async () => {
    const a = await search({ q: TAG, limit: 2, page: 1 });
    const b = await search({ q: TAG, limit: 2, page: 2 });
    expect(a.total).toBe(4);
    expect(new Set([...ids(a.items), ...ids(b.items)]).size).toBe(4);
  });

  it('favoris (6.8) : idempotents en concurrence, visibilité, historique', async () => {
    await Promise.all(
      Array.from({ length: 5 }, () =>
        favorites.setEvent(users.v1.userId, ev.festival, true),
      ),
    );
    expect(
      await prisma.favorite_event.count({
        where: { user_id: users.v1.userId },
      }),
    ).toBe(1);
    expect(
      codeOf(await fail(favorites.setEvent(users.v1.userId, ev.draft, true))),
    ).toBeUndefined();
    await expect(
      favorites.setEvent(users.v1.userId, ev.draft, true),
    ).rejects.toBeInstanceOf(HttpException);
    const flagged = await search({ q: TAG }, users.v1);
    expect(
      (flagged.items as { id: number; favorite: boolean }[]).find(
        (i) => i.id === ev.festival,
      )!.favorite,
    ).toBe(true);
    expect(
      (await search({ q: TAG })).items.every(
        (i) => !(i as { favorite: boolean }).favorite,
      ),
    ).toBe(true);
    // Historique : l'événement terminé reste listé avec son statut, jamais ajoutable
    await prisma.favorite_event.create({
      data: { user_id: users.v1.userId, event_id: ev.ended },
    });
    await prisma.favorite_event.create({
      data: { user_id: users.v1.userId, event_id: ev.suspended },
    });
    const history = await favorites.list(
      users.v1.userId,
      'events',
      'history',
      1,
    );
    expect(history.items).toEqual([
      expect.objectContaining({ id: ev.ended, status: 'end' }),
    ]);
    const current = await favorites.list(
      users.v1.userId,
      'events',
      'current',
      1,
    );
    expect(ids(current.items)).toEqual([ev.festival]); // suspendue : jamais exposée
  });

  it('suivis (6.8) : compteur public sans identité, notification de publication', async () => {
    await favorites.setFollow(users.v1.userId, org, true);
    await favorites.setFollow(users.v2.userId, org, true);
    const pub = await favorites.followers(org, null);
    expect(pub).toEqual({ followers: 2, following: false });
    await prisma.notification_preference.create({
      data: { user_id: users.v2.userId, followed_publication: false },
    });
    await prisma.$transaction((tx) =>
      notifyFollowersOfPublication(tx, ev.festival, users.owner.userId),
    );
    const notes = await prisma.notification.findMany({
      where: { event_id: ev.festival, kind: 'followed_organization_event' },
    });
    expect(notes.map((n) => n.user_id)).toEqual([users.v1.userId]);
    expect(notes[0].body).not.toContain('l8');
  });

  it('recherches enregistrées (6.9) : limite sous concurrence, base, alerte groupée et dédupliquée, place libérée', async () => {
    const created = await Promise.allSettled(
      Array.from({ length: 22 }, (_, i) =>
        searches.create(users.outsider.userId, {
          name: `R${i}`,
          criteria: { q: 'rien' },
        }),
      ),
    );
    expect(created.filter((r) => r.status === 'fulfilled')).toHaveLength(20);
    expect(
      codeOf(
        (created.find((r) => r.status === 'rejected') as PromiseRejectedResult)
          .reason,
      ),
    ).toBe('SAVED_SEARCH_LIMIT');

    const a = await searches.create(users.v1.userId, {
      name: 'Mes collectes',
      criteria: { q: `collecte ${TAG}` },
      alert: 'immediate',
    });
    await searches.create(users.v1.userId, {
      name: 'Tout TAG',
      criteria: { q: TAG },
      alert: 'immediate',
    });
    await prisma.saved_search.updateMany({
      where: { user_id: users.v1.userId },
      data: { next_check_at: new Date(0) },
    });
    await searches.processDue(new Date());
    expect(
      await prisma.notification.count({
        where: { user_id: users.v1.userId, kind: 'saved_search_alert' },
      }),
    ).toBe(0); // base

    await makeEvent('newcollect', { name: `Collecte bis ${TAG}` });
    // Pire cas, indépendant de la vitesse : nouveau résultat trouvé dans la seconde même de la
    // dernière consultation (colonnes à la seconde) — il doit rester « nouveau ».
    const sameSecond = new Date();
    await prisma.saved_search.updateMany({
      where: { user_id: users.v1.userId },
      data: { next_check_at: new Date(0), seen_at: sameSecond },
    });
    await searches.processDue(sameSecond);
    const alerts = await prisma.notification.findMany({
      where: { user_id: users.v1.userId, kind: 'saved_search_alert' },
    });
    expect(alerts).toHaveLength(1); // deux recherches concordantes, un seul envoi
    expect(alerts[0].title).toContain('Nouveau résultat');
    await prisma.saved_search.updateMany({
      where: { user_id: users.v1.userId },
      data: { next_check_at: new Date(0) },
    });
    await searches.processDue(new Date(Date.now() + 60_000));
    expect(
      await prisma.notification.count({
        where: { user_id: users.v1.userId, kind: 'saved_search_alert' },
      }),
    ).toBe(1);
    const list = await searches.list(users.v1.userId);
    expect(list.find((s) => s.id === a.id)!.newCount).toBe(1);
    // Consulter marque vu, même un résultat horodaté à la seconde suivante
    await searches.seen(users.v1.userId, a.id);
    expect(
      (await searches.list(users.v1.userId)).find((s) => s.id === a.id)!
        .newCount,
    ).toBe(0);

    // Place libérée : « disponible » devient compatible → nouvelle alerte
    await searches.create(users.v2.userId, {
      name: 'Places',
      criteria: { q: `complet ${TAG}`, availability: 'available' },
      alert: 'immediate',
    });
    await prisma.task_assign.updateMany({
      where: { slot_id: slots['full.0.0'] },
      data: { status: assignment_status.cancelled, active_slot_id: null },
    });
    loader.invalidateAll();
    await prisma.saved_search.updateMany({
      where: { user_id: users.v2.userId },
      data: { next_check_at: new Date(0) },
    });
    await searches.processDue(new Date(Date.now() + 120_000));
    expect(
      await prisma.notification.count({
        where: { user_id: users.v2.userId, kind: 'saved_search_alert' },
      }),
    ).toBe(1);
  });

  it('outbox (6.8, 6.9) : préférences et validité revérifiées à l’envoi', async () => {
    const alert = await prisma.notification.findFirstOrThrow({
      where: { user_id: users.v1.userId, kind: 'saved_search_alert' },
    });
    // Recherches sans e-mail : abandon ; option e-mail cochée ensuite : envoi
    expect(await discoveryEmailSkip(prisma, alert)).toBe('PREFERENCE_OFF');
    await prisma.saved_search.updateMany({
      where: { user_id: users.v1.userId },
      data: { alert_email: true },
    });
    expect(await discoveryEmailSkip(prisma, alert)).toBeNull();
    await prisma.saved_search.updateMany({
      where: { user_id: users.v1.userId },
      data: { alert: 'off' },
    });
    expect(await discoveryEmailSkip(prisma, alert)).toBe('PREFERENCE_OFF');
    // Publication d'une association suivie : désabonné entre-temps → abandon
    const pub = await prisma.notification.findFirstOrThrow({
      where: { user_id: users.v1.userId, kind: 'followed_organization_event' },
    });
    expect(await discoveryEmailSkip(prisma, pub)).toBeNull();
    await favorites.setFollow(users.v1.userId, org, false);
    expect(await discoveryEmailSkip(prisma, pub)).toBe('PREFERENCE_OFF');
    await favorites.setFollow(users.v1.userId, org, true);
    // Place libérée : créneau redevenu complet → sans objet. État de départ posé ici (place
    // libre), sans dépendre de l'issue du test précédent.
    await prisma.task_assign.updateMany({
      where: { slot_id: slots['full.0.0'] },
      data: { status: assignment_status.cancelled, active_slot_id: null },
    });
    const fake = {
      user_id: users.v1.userId,
      kind: 'favorite_seat_available' as const,
      resource_type: 'task_slot',
      resource_id: slots['full.0.0'],
      dedupe_key: 'x',
    };
    expect(await discoveryEmailSkip(prisma, fake)).toBe('PREFERENCE_OFF');
    await favorites.setSlot(users.v1.userId, slots['full.0.0'], true);
    expect(await discoveryEmailSkip(prisma, fake)).toBeNull();
    const taskId = (
      await prisma.task_slot.findUniqueOrThrow({
        where: { id: slots['full.0.0'] },
      })
    ).task_id;
    const a = await prisma.task_assign.create({
      data: {
        task_id: taskId,
        user_id: users.outsider.userId,
        slot_id: slots['full.0.0'],
        status: assignment_status.active,
        slot_task: {},
        active_slot_id: slots['full.0.0'],
      },
    });
    expect(await discoveryEmailSkip(prisma, fake)).toBe('OBSOLETE');
    await prisma.task_assign.update({
      where: { id: a.id },
      data: { status: assignment_status.cancelled, active_slot_id: null },
    });
    await favorites.setSlot(users.v1.userId, slots['full.0.0'], false);
  });

  it('mission favorite : place libérée signalée une seule fois', async () => {
    const slot = slots['festival.1.0'];
    await favorites.setSlot(users.outsider.userId, slot, true);
    const taskId = (
      await prisma.task_slot.findUniqueOrThrow({ where: { id: slot } })
    ).task_id;
    const assign = await prisma.task_assign.create({
      data: {
        task_id: taskId,
        user_id: users.v2.userId,
        slot_id: slot,
        status: assignment_status.active,
        slot_task: {},
        active_slot_id: slot,
      },
    });
    await jobs.favoriteSeats(new Date());
    expect(
      (
        await prisma.favorite_slot.findFirstOrThrow({
          where: { user_id: users.outsider.userId, slot_id: slot },
        })
      ).was_full,
    ).toBe(true);
    await prisma.task_assign.update({
      where: { id: assign.id },
      data: { status: assignment_status.cancelled, active_slot_id: null },
    });
    await jobs.favoriteSeats(new Date());
    await jobs.favoriteSeats(new Date());
    expect(
      await prisma.notification.count({
        where: {
          user_id: users.outsider.userId,
          kind: 'favorite_seat_available',
        },
      }),
    ).toBe(1);
  });

  it('lieux (6.5) : 5 au plus en concurrence, positions arrondies, un principal', async () => {
    const r = await Promise.allSettled(
      Array.from({ length: 7 }, (_, i) =>
        me.createPlace(users.v2.userId, {
          name: `L${i}`,
          label: 'Metz',
          lat: 49.119345,
          lng: 6.175712,
        }),
      ),
    );
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(5);
    const places = await me.places(users.v2.userId);
    expect(places.filter((p) => p.isPrimary)).toHaveLength(1);
    expect(places[0]).toMatchObject({ lat: 49.12, lng: 6.18 });
  });

  it('historique (6.3, 6.14) : 10 entrées dédupliquées, désactivation = effacement', async () => {
    for (let i = 0; i < 12; i++)
      await me.addHistory(users.v2.userId, `recherche ${i}`);
    await me.addHistory(users.v2.userId, 'RECHERCHE 11');
    const h = await me.history(users.v2.userId);
    expect(h).toHaveLength(10);
    expect(h[0].query).toBe('RECHERCHE 11');
    await me.updatePreferences(users.v2.userId, { searchHistory: false });
    expect(await me.history(users.v2.userId)).toHaveLength(0);
    expect(await me.addHistory(users.v2.userId, 'x')).toEqual({ saved: false });
  });

  it('calendrier et ICS (6.12) : entrées dérivées, sans doublon', async () => {
    const slot = slots['festival.0.0'];
    const taskId = (
      await prisma.task_slot.findUniqueOrThrow({ where: { id: slot } })
    ).task_id;
    await prisma.task_assign.create({
      data: {
        task_id: taskId,
        user_id: users.v1.userId,
        slot_id: slot,
        status: assignment_status.active,
        slot_task: {},
        active_slot_id: slot,
      },
    });
    await prisma.user_apply_task.create({
      data: {
        task_id: taskId,
        user_id: users.v1.userId,
        slot_id: slots['nancy.0.0'],
        state: user_apply_task_state.in_progress,
        slot_task: {},
        active_slot_id: slots['nancy.0.0'],
      },
    });
    const day = (h: number) =>
      new Date(Date.now() + h * H).toISOString().slice(0, 10);
    const cal = await calendar.calendar(
      users.v1.userId,
      day(-24),
      day(24 * 10),
      true,
    );
    const kinds = cal.items.map((i) => i.kind).sort();
    expect(kinds).toEqual(['application', 'assignment']); // festival favori : déjà engagé → pas de doublon
    expect(new Set(cal.items.map((i) => i.key)).size).toBe(cal.items.length);
    const ics = await calendar.ics(users.v1.userId);
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(ics).toMatch(/UID:assignment-\d+@benevolink/);
    await expect(
      calendar.calendar(users.v1.userId, day(0), day(24 * 200), false),
    ).rejects.toBeInstanceOf(HttpException);
  });

  it('galerie (6.7, 6.15) : variantes, antivirus, droits, quota', async () => {
    const file = (name: string, b: Buffer) => ({
      originalname: name,
      size: b.length,
      buffer: b,
    });
    await expect(
      media.upload(ev.festival, users.v1, file('a.png', png(900, 600))),
    ).rejects.toBeInstanceOf(HttpException);
    const ok = await media.upload(
      ev.festival,
      users.owner,
      file('a.png', png(900, 600)),
    );
    expect(ok.status).toBe('available');
    expect(ok.variants).toEqual([400, 800, 1600]);
    const served = await media.content(ok.id, 1600, undefined);
    expect(served.cacheControl).toContain('public');
    verdict = () => 'stream: Eicar-Signature FOUND';
    const bad = await media.upload(
      ev.festival,
      users.owner,
      file('b.png', png(50, 50)),
    );
    expect(bad.status).toBe('infected');
    await expect(media.content(bad.id, 400, undefined)).rejects.toBeInstanceOf(
      HttpException,
    );
    verdict = () => null; // antivirus indisponible
    const waiting = await media.upload(
      ev.festival,
      users.owner,
      file('c.png', png(50, 50)),
    );
    expect(waiting.status).toBe('quarantined');
    await expect(
      media.content(waiting.id, 400, undefined),
    ).rejects.toBeInstanceOf(HttpException);
    verdict = () => 'stream: OK';
    await prisma.event_media.update({
      where: { id: waiting.id },
      data: { next_scan_at: new Date(0) },
    });
    await media.rescan(new Date());
    expect(
      (
        await prisma.event_media.findUniqueOrThrow({
          where: { id: waiting.id },
        })
      ).status,
    ).toBe('available');
    expect(
      codeOf(
        await fail(
          media.upload(ev.festival, users.owner, file('x.jpg', png(10, 10))),
        ),
      ),
    ).toBe('TYPE_MISMATCH');
    // brouillon : jamais public, visible de l'équipe
    const d = await media.upload(
      ev.draft,
      users.owner,
      file('d.png', png(50, 50)),
    );
    await expect(media.content(d.id, 400, undefined)).rejects.toBeInstanceOf(
      HttpException,
    );
    expect(
      (await media.content(d.id, 400, users.owner)).cacheControl,
    ).toContain('private');
    for (let i = 0; i < 8; i++)
      await media.upload(
        ev.festival,
        users.owner,
        file(`n${i}.png`, png(20, 20)),
      );
    expect(
      codeOf(
        await fail(
          media.upload(ev.festival, users.owner, file('z.png', png(20, 20))),
        ),
      ),
    ).toBe('MEDIA_LIMIT');
    const cards = await search({ q: `festival ${TAG}` });
    expect(
      (cards.items[0] as { image: { mediaId: number } }).image.mediaId,
    ).toBe(ok.id);
  });

  it('galerie (C2) : photo retirée pendant son analyse → jamais remise en service, fichiers supprimés', async () => {
    const paused = blockAt(storage, 'move');
    const uploading = media
      .upload(ev.draft, users.owner, {
        originalname: 'r.png',
        size: png(60, 40).length,
        buffer: png(60, 40),
      })
      .then(
        (value) => ({ value }),
        (error: unknown) => ({ error }),
      );
    await paused.reached;
    const pending = await prisma.event_media.findFirstOrThrow({
      where: { event_id: ev.draft, status: 'quarantined' },
      orderBy: { id: 'desc' },
    });
    await media.remove(pending.id, users.owner);
    paused.release();
    const result = await uploading;
    expect('error' in result ? result.error : null).toBeNull();
    const after = await prisma.event_media.findUniqueOrThrow({
      where: { id: pending.id },
    });
    expect(after.status).toBe('deleted');
    for (const area of ['media', 'media_quarantine'] as const)
      for (const w of after.variants as number[])
        expect(
          await storage.exists(area, variantKey(after.storage_key, w as 400)),
        ).toBe(false);
  });

  it('accueil (6.2, 6.13) : sections publiques sans données privées, personnalisation désactivable', async () => {
    const pub = await home.home({}, null);
    expect(pub.shortcuts).toBeNull();
    expect(
      pub.sections.every((s) => s.items.length > 0 && s.items.length <= 12),
    ).toBe(true);
    expect(
      pub.sections.every(
        (s) => !['recommended', 'favorites', 'followed'].includes(s.key),
      ),
    ).toBe(true);
    // Raccourci « Candidatures à traiter » : lien direct quand un seul événement est concerné
    const team = await home.home({}, users.owner.userId);
    const pendingEvents = new Set(
      (
        await prisma.user_apply_task.findMany({
          where: {
            state: user_apply_task_state.in_progress,
            slot: { status: { not: 'cancelled' }, end: { gt: new Date() } },
            task: { event: { organization_id: org } },
          },
          select: { task: { select: { event_id: true } } },
        })
      ).map((a) => a.task.event_id),
    );
    expect(team.shortcuts?.decideEventId ?? null).toBe(
      pendingEvents.size === 1 ? [...pendingEvents][0] : null,
    );
    const mine = await home.home({}, users.v1.userId);
    const keys = [...mine.sections.map((s) => s.key), ...mine.pending];
    expect(keys).toContain('favorites');
    await me.updatePreferences(users.v1.userId, { personalization: false });
    const off = await home.home({}, users.v1.userId);
    expect([...off.sections.map((s) => s.key), ...off.pending]).not.toContain(
      'recommended',
    );
    await me.updatePreferences(users.v1.userId, { homeSections: ['upcoming'] });
    const manual = await home.home({}, users.v1.userId);
    expect(manual.sections.map((s) => s.key)).toEqual(['upcoming']);
  });

  it('géocodage en panne (6.5) : communes connues, mode dégradé', async () => {
    const spy = jest
      .spyOn(geoProvider, 'search')
      .mockRejectedValue(new ProviderUnavailableError('NETWORK'));
    const r = await geo.search('Nanc');
    expect(r.degraded).toBe(true);
    expect(r.results[0]).toMatchObject({ city: 'Nancy', postcode: '54000' });
    spy.mockRestore();
  });

  it('suppression du compte (6.14) : nouvelles données privées effacées', async () => {
    const u = users.v1.userId;
    await prisma.$transaction((tx) => anonymizeDiscovery(tx, u));
    const counts = await Promise.all([
      prisma.favorite_event.count({ where: { user_id: u } }),
      prisma.organization_follow.count({ where: { user_id: u } }),
      prisma.saved_search.count({ where: { user_id: u } }),
      prisma.search_history.count({ where: { user_id: u } }),
      prisma.user_place.count({ where: { user_id: u } }),
      prisma.discovery_preference.count({ where: { user_id: u } }),
    ]);
    expect(counts).toEqual([0, 0, 0, 0, 0, 0]);
  });
});
