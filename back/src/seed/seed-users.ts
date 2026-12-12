/**
 * Comptes de démonstration (`prenom.nom@recette.benevolink.test`), tous avec SEED_PASSWORD haché
 * par argon2 (comme `AuthService`), plus deux administrateurs FICTIFS (`ADMIN_ACCOUNTS`) : aucun
 * compte réel n'est copié dans la base de recette.
 */
import * as argon2 from 'argon2';
import { CITIES, DOMAINS, FIRST_NAMES, LAST_NAMES, SKILLS } from './seed-data';
import { PERSONAS, type Persona } from './seed-personas';
import { SEED_DOMAIN, type SeedContext, type SeedUser } from './seed-context';

function generatedPersonas(
  ctx: SeedContext,
  taken: Set<string>,
  count: number,
) {
  const out: Persona[] = [];
  let i = 0;
  while (out.length < count && i < 5000) {
    i++;
    const first = ctx.rng.pick(FIRST_NAMES);
    const last = ctx.rng.pick(LAST_NAMES);
    const key = `${slug(first)}.${slug(last)}`;
    if (taken.has(key)) continue;
    taken.add(key);
    out.push({
      key,
      roles: ['bénévole'],
      scenario: 'Bénévole (candidatures, missions, évaluations, salon).',
      city: ctx.rng.int(0, CITIES.length - 1),
    });
  }
  return out;
}

export function slug(text: string) {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z]+/g, '-')
    .replace(/^-|-$/g, '');
}

function names(key: string): [string, string] {
  const [f, l] = key.split('.');
  const find = (list: readonly string[], s: string) =>
    list.find((x) => slug(x) === s) ?? s.charAt(0).toUpperCase() + s.slice(1);
  return [find(FIRST_NAMES, f), find(LAST_NAMES, l)];
}

/** Administrateurs fictifs de la recette (même mot de passe que les autres comptes). */
export const ADMIN_ACCOUNTS = [
  { key: 'admin.recette', firstName: 'Alex', lastName: 'Admin' },
  { key: 'moderation.recette', firstName: 'Morgan', lastName: 'Moderation' },
] as const;

/** Comptes administrateurs fictifs, adresse vérifiée, sans activité bénévole ni association. */
export async function seedAdmins(ctx: SeedContext, password: string) {
  const created = new Date(ctx.now.getTime() - ctx.days(400));
  for (const admin of ADMIN_ACCOUNTS)
    await ctx.db.user.create({
      data: {
        mail: `${admin.key}@${SEED_DOMAIN}`,
        password: await argon2.hash(password),
        role: 'admin',
        email_verified_at: created,
        created_at: created,
        profil: {
          create: { first_name: admin.firstName, last_name: admin.lastName },
        },
      },
      select: { id: true },
    });
}

const BIOS = [
  'Disponible le week-end, j’aime les missions au contact du public.',
  'Retraitée, je donne de mon temps aux associations de mon quartier.',
  'Étudiant, je cherche des missions ponctuelles en soirée.',
  'Ancien cuisinier, à l’aise en cuisine collective.',
  'Passionnée de nature et de randonnée.',
  'Je découvre le bénévolat, toutes les missions m’intéressent !',
  null,
];

export async function seedUsers(
  ctx: SeedContext,
  password: string,
  total = 80,
) {
  const { rng } = ctx;
  const taken = new Set(PERSONAS.map((p) => p.key));
  const all = [
    ...PERSONAS,
    ...generatedPersonas(ctx, taken, total - PERSONAS.length),
  ];
  const skillNames = SKILLS.map((s) => s.name);
  // Hachage argon2 (comme AuthService) hors transaction, un sel par compte
  const hashes = await Promise.all(all.map(() => argon2.hash(password)));
  await ctx.batch(async () => {
    for (const [index, p] of all.entries()) {
      const [firstName, lastName] = names(p.key);
      const city = CITIES[p.city ?? 0];
      const verified = p.verified !== false;
      const created = new Date(ctx.now.getTime() - ctx.days(rng.int(100, 400)));
      // Deux comptes générés sans profil : inscription non terminée
      const withProfile = index < all.length - 2;
      const user = await ctx.db.user.create({
        data: {
          mail: `${p.key}@${SEED_DOMAIN}`,
          password: hashes[index],
          role: 'volunteer',
          email_verified_at: verified ? created : null,
          created_at: created,
          ...(withProfile
            ? {
                profil: {
                  create: {
                    first_name: firstName,
                    last_name: lastName,
                    description: rng.pick(BIOS),
                    phone_number: `06 ${String(10 + (index % 89)).padStart(2, '0')} 00 ${String(index % 100).padStart(2, '0')} ${String((index * 7) % 100).padStart(2, '0')}`,
                    address: {
                      create: {
                        num: String(rng.int(1, 80)),
                        street: rng.pick(city.streets),
                        city: city.city,
                        postal_code: city.postal,
                        country: 'France',
                        latitude: city.lat,
                        longitude: city.lng,
                      },
                    },
                  },
                },
              }
            : {}),
        },
        select: { id: true },
      });
      const seedUser: SeedUser = {
        id: user.id,
        key: p.key,
        mail: `${p.key}@${SEED_DOMAIN}`,
        firstName,
        lastName,
        verified,
        roles: withProfile ? p.roles : [...p.roles, 'profil non renseigné'],
        scenario: withProfile
          ? p.scenario
          : 'Inscription sans profil : compléter le profil bénévole.',
      };
      ctx.users.set(p.key, seedUser);

      if (!withProfile) continue;
      // Compétences (niveau facultatif 1-3) et domaines d'intérêt
      for (const skill of rng.sample(skillNames, rng.int(1, 4)))
        await ctx.db.user_skill.create({
          data: {
            user_id: user.id,
            skill_name: skill,
            level: rng.chance(0.7) ? rng.int(1, 3) : null,
          },
        });
      await ctx.db.user_domain.createMany({
        data: rng
          .sample(DOMAINS, rng.int(1, 3))
          .map((domain_name) => ({ user_id: user.id, domain_name })),
      });
    }
    await seedPreferences(ctx);
  });
}

/** Préférences variées (lignes absentes = valeurs par défaut pour les autres). */
async function seedPreferences(ctx: SeedContext) {
  const volunteers = [...ctx.users.values()];
  for (const [i, u] of volunteers.entries()) {
    if (i % 4 === 0)
      await ctx.db.notification_preference.create({
        data: {
          user_id: u.id,
          mission_reminder_email: i % 8 !== 0,
          offer_reminder_email: true,
          info_email: i % 3 !== 0,
          info_in_app: i % 12 !== 0,
          followed_publication: true,
          favorite_seat: i % 5 !== 0,
          favorite_change: true,
          favorite_reminder: i % 2 === 0,
          discovery_email: i % 6 === 0,
        },
      });
    if (i % 5 === 1)
      await ctx.db.chat_preference.create({
        data: {
          user_id: u.id,
          hide_presence: i % 10 === 1,
          mention_email: i % 3 !== 0,
          reply_email: i % 2 === 0,
          digest: (['never', 'hourly', 'daily', 'weekly'] as const)[i % 4],
        },
      });
  }
}
