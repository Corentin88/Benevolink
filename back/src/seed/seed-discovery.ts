/**
 * Découverte (lot 8) par les services réels : associations suivies (AVANT les publications, pour
 * les notifications d'abonnés), favoris d'événements et de créneaux, recherches enregistrées
 * (baseline posée par le service), lieux, préférences et historique de recherche.
 */
import { FavoritesService } from 'src/discovery/favorites.service';
import { MeService } from 'src/discovery/me.service';
import { SavedSearchService } from 'src/discovery/saved-search.service';
import { CITIES } from './seed-data';
import { ORGS } from './seed-data-orgs';
import type { SeedContext } from './seed-context';

export async function seedFollows(ctx: SeedContext) {
  const favorites = ctx.get(FavoritesService);
  const visible = ORGS.filter((o) =>
    ['verified', 'unverified'].includes(o.state),
  );
  let n = 0;
  for (const [i, u] of [...ctx.users.values()].entries()) {
    if (i % 2 === 1) continue;
    for (const spec of ctx.rng.sample(visible, ctx.rng.int(1, 3))) {
      const org = ctx.org(spec.key);
      if (org.ownerId === u.id || org.managerIds.includes(u.id)) continue;
      if (
        await ctx.attempt('suivi', () =>
          favorites.setFollow(u.id, org.id, true),
        )
      )
        n++;
    }
  }
  ctx.note(
    'Découverte',
    `${n} suivis d’associations (notifications de publication reçues par les abonnés).`,
  );
}

export async function seedDiscovery(ctx: SeedContext) {
  const favorites = ctx.get(FavoritesService);
  const searches = ctx.get(SavedSearchService);
  const me = ctx.get(MeService);
  const future = ctx.events.filter(
    (e) =>
      ['upcoming', 'urgent', 'full', 'far'].includes(e.kind) &&
      !e.key.startsWith('banque'),
  );

  // Favoris d'événements et de créneaux (un créneau complet : alerte « place libérée »)
  const fans = [...ctx.users.values()].filter(
    (u, i) => u.verified && i % 3 === 0,
  );
  let favs = 0;
  for (const u of fans) {
    for (const e of ctx.rng.sample(future, ctx.rng.int(1, 4)))
      if (
        await ctx.attempt('favori événement', () =>
          favorites.setEvent(u.id, e.id, true),
        )
      )
        favs++;
    const e = ctx.rng.pick(future);
    const slot = e.slots.find((s) => s.start.getTime() > ctx.now.getTime());
    if (
      slot &&
      (await ctx.attempt('favori créneau', () =>
        favorites.setSlot(u.id, slot.id, true),
      ))
    )
      favs++;
  }
  const adam = ctx.user('adam.perrin');
  const full = ctx.events.find((e) => e.kind === 'full');
  if (full?.slots[0])
    await ctx.attempt('favori complet', () =>
      favorites.setSlot(adam.id, full.slots[0].id, true),
    );

  // Lieux enregistrés (position approximative)
  const placed = [...ctx.users.values()].filter(
    (u, i) => u.verified && i % 4 === 1,
  );
  for (const u of [adam, ...placed]) {
    const city = ctx.rng.pick(CITIES);
    await ctx.attempt('lieu', () =>
      me.createPlace(u.id, {
        name: 'Domicile',
        label: `${city.city} (${city.postal})`,
        lat: city.lat,
        lng: city.lng,
        radiusKm: 20,
        isPrimary: true,
      }),
    );
  }
  const lyon = CITIES[0];
  await ctx.attempt('lieu travail', () =>
    me.createPlace(adam.id, {
      name: 'Travail',
      label: `${lyon.city} (${lyon.postal})`,
      lat: lyon.lat,
      lng: lyon.lng,
      radiusKm: 10,
    }),
  );

  // Recherches enregistrées : alertes immédiate / quotidienne / hebdomadaire / coupée
  const saved = [
    {
      user: adam,
      name: 'Week-ends à Paris',
      criteria: {
        lat: 48.8566,
        lng: 2.3522,
        radius: 15,
        place: 'Paris',
        period: 'weekend',
      },
      alert: 'immediate',
      alertEmail: true,
    },
    {
      user: adam,
      name: 'Missions urgentes',
      criteria: { urgency: ['urgent'] },
      alert: 'daily',
    },
    {
      user: adam,
      name: 'Environnement',
      criteria: { domains: ['Environnement'], mode: 'missions' },
      alert: 'weekly',
    },
    {
      user: ctx.user('zoe.guerin'),
      name: 'Collectes à Lyon',
      criteria: {
        q: 'collecte',
        lat: lyon.lat,
        lng: lyon.lng,
        radius: 20,
        place: 'Lyon',
      },
      alert: 'off',
    },
    {
      user: ctx.user('jules.boyer'),
      name: 'Soirées',
      criteria: { timeOfDay: ['evening'] },
      alert: 'daily',
    },
  ];
  for (const s of saved)
    await ctx.attempt('recherche enregistrée', () =>
      searches.create(s.user.id, {
        name: s.name,
        criteria: s.criteria,
        alert: s.alert,
        alertEmail: s.alertEmail === true,
      }),
    );

  // Préférences : personnalisation coupée (Lina), catégories souhaitées, sections d'accueil
  const lina = ctx.user('lina.robin');
  await ctx.attempt('préférences lina', () =>
    me.updatePreferences(lina.id, {
      personalization: false,
      searchHistory: false,
      rememberFilters: false,
    }),
  );
  await ctx.attempt('préférences adam', () =>
    me.updatePreferences(adam.id, {
      preferredCategories: ['Animation', 'Logistique'],
    }),
  );
  // Historique des recherches textuelles
  for (const u of [adam, ctx.user('zoe.guerin'), ctx.user('jules.boyer')])
    for (const q of ctx.rng.sample(
      [
        'collecte',
        'festival',
        'nettoyage plage',
        'maraude',
        'course',
        'refuge chiens',
      ],
      3,
    ))
      await ctx.attempt('historique', () => me.addHistory(u.id, q));
  ctx.note(
    'Découverte',
    `${favs} favoris, ${saved.length} recherches enregistrées (adam.perrin : alertes), lieux et préférences variés ; lina.robin sans personnalisation.`,
  );
}
