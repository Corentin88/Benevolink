/**
 * Plan des 100 événements de recette : scénarios clés puis volumes par type (passés, en cours,
 * urgents, complets, à venir, lointains, annulés, brouillons), dates relatives à l'exécution.
 */
import type { EventKind, SeedContext } from './seed-context';

export interface EventSpec {
  key: string;
  org: string;
  kind: EventKind;
  /** Début et fin publics */
  start: Date;
  end: Date;
  tasks: number;
  /** Mission « après » qui prolonge la fin effective */
  after?: boolean;
  /** Mission « avant » (installation) */
  before?: boolean;
  /** Adresse sans coordonnées (hors carte) */
  offMap?: boolean;
  /** Capacités réduites (complet) */
  small?: boolean;
  /** Créateur (principal) : gestionnaire plutôt que propriétaire */
  byManager?: boolean;
  /** Brouillon incomplet (sans mission) */
  empty?: boolean;
  title?: string;
}

const ACTIVE_ORGS = [
  'entraide',
  'jardins',
  'courir',
  'festival',
  'littoral',
  'maraude',
  'soutien',
  'refuge',
  'vélo',
  'seniors',
  'montagne',
  'concerts',
];

export function plan(ctx: SeedContext): EventSpec[] {
  const { rng } = ctx;
  const specs: EventSpec[] = [];
  const day = (offset: number, hour: number, length: number) => {
    const start = ctx.at(offset, hour);
    return { start, end: new Date(start.getTime() + ctx.hours(length)) };
  };
  let o = 0;
  const nextOrg = () => ACTIVE_ORGS[o++ % ACTIVE_ORGS.length];

  // Scénarios clés
  specs.push({
    key: 'entraide-passe',
    org: 'entraide',
    kind: 'past',
    ...day(-6, 9, 8),
    tasks: 4,
    before: true,
    title: 'Grande collecte d’automne',
  });
  specs.push({
    key: 'course-jour',
    org: 'courir',
    kind: 'today',
    start: ctx.fromNow(-ctx.hours(2)),
    end: ctx.fromNow(ctx.hours(4)),
    tasks: 3,
    title: 'Course solidaire des bords de Loire',
  });
  specs.push({
    key: 'festival',
    org: 'festival',
    kind: 'upcoming',
    start: ctx.at(12, 10),
    end: ctx.at(14, 23),
    tasks: 5,
    before: true,
    after: true,
    title: 'Festival des Arts de Rue',
  });
  specs.push({
    key: 'maraude-urgente',
    org: 'maraude',
    kind: 'urgent',
    start: ctx.fromNow(ctx.hours(30)),
    end: ctx.fromNow(ctx.hours(35)),
    tasks: 2,
    title: 'Maraude de soirée — renfort',
  });
  specs.push({
    key: 'refuge-complet',
    org: 'refuge',
    kind: 'full',
    ...day(9, 10, 6),
    tasks: 2,
    small: true,
    title: 'Portes ouvertes du refuge',
  });
  specs.push({
    key: 'montagne-apres',
    org: 'montagne',
    kind: 'far',
    ...day(75, 8, 9),
    tasks: 3,
    after: true,
    title: 'Entretien des sentiers du Semnoz',
  });
  specs.push({
    key: 'velo-horscarte',
    org: 'vélo',
    kind: 'upcoming',
    ...day(16, 14, 4),
    tasks: 2,
    offMap: true,
    title: 'Bourse aux vélos (lieu à confirmer)',
  });
  specs.push({
    key: 'concert-delegue',
    org: 'concerts',
    kind: 'upcoming',
    ...day(20, 18, 5),
    tasks: 3,
    title: 'Concert de soutien de l’hiver',
  });
  specs.push({
    key: 'maraude-exclusion',
    org: 'maraude',
    kind: 'upcoming',
    ...day(8, 19, 4),
    tasks: 2,
    title: 'Maraude du jeudi',
  });
  specs.push({
    key: 'festival-report',
    org: 'festival',
    kind: 'upcoming',
    ...day(18, 15, 6),
    tasks: 3,
    title: 'Scène ouverte de décembre',
  });

  // Archivée / suspendue : historique ; la suspendue garde un événement publié à venir
  for (let i = 0; i < 3; i++)
    specs.push({
      key: `theatre-${i}`,
      org: 'theatre',
      kind: 'past',
      ...day(-80 + i * 20, 19, 4),
      tasks: 2,
    });
  for (let i = 0; i < 3; i++)
    specs.push({
      key: `banque-${i}`,
      org: 'banque',
      kind: 'past',
      ...day(-70 + i * 25, 10, 5),
      tasks: 2,
    });
  specs.push({
    key: 'banque-avenir',
    org: 'banque',
    kind: 'upcoming',
    ...day(15, 10, 5),
    tasks: 2,
  });

  // Volumes : passés, en cours, urgents, complets, à venir, lointains, annulés, brouillons
  for (let i = 0; i < 30; i++) {
    const offset = -2 - Math.floor((i * 86) / 30);
    specs.push({
      key: `passe-${i}`,
      org: nextOrg(),
      kind: 'past',
      ...day(offset, rng.pick([8, 9, 10, 14]), rng.int(3, 8)),
      tasks: rng.int(2, 4),
      before: i % 5 === 0,
      after: i % 7 === 0,
      byManager: i % 4 === 1,
    });
  }
  for (let i = 0; i < 3; i++)
    specs.push({
      key: `jour-${i}`,
      org: nextOrg(),
      kind: 'today',
      start: ctx.fromNow(-ctx.hours(1 + i)),
      end: ctx.fromNow(ctx.hours(3 + i)),
      tasks: 2,
    });
  for (let i = 0; i < 4; i++)
    specs.push({
      key: `urgent-${i}`,
      org: nextOrg(),
      kind: 'urgent',
      start: ctx.fromNow(ctx.hours(22 + i * 5)),
      end: ctx.fromNow(ctx.hours(26 + i * 5)),
      tasks: 2,
    });
  for (let i = 0; i < 3; i++)
    specs.push({
      key: `complet-${i}`,
      org: nextOrg(),
      kind: 'full',
      ...day(4 + i * 6, 10, 5),
      tasks: 2,
      small: true,
    });
  for (let i = 0; i < 27; i++)
    specs.push({
      key: `avenir-${i}`,
      org: nextOrg(),
      kind: 'upcoming',
      ...day(
        3 + Math.floor((i * 40) / 27),
        rng.pick([9, 10, 14, 18]),
        rng.int(3, 7),
      ),
      tasks: rng.int(2, 4),
      before: i % 6 === 0,
      after: i % 8 === 3,
      offMap: i === 11,
      byManager: i % 5 === 2,
    });
  for (let i = 0; i < 5; i++)
    specs.push({
      key: `lointain-${i}`,
      org: nextOrg(),
      kind: 'far',
      ...day(60 + i * 22, 9, 7),
      tasks: rng.int(2, 3),
    });
  for (let i = 0; i < 5; i++)
    specs.push({
      key: `annule-${i}`,
      org: nextOrg(),
      kind: 'cancelled',
      ...day(6 + i * 5, 10, 5),
      tasks: 2,
    });
  for (let i = 0; i < 6; i++)
    specs.push({
      key: `brouillon-${i}`,
      org: i < 2 ? 'soutien' : nextOrg(),
      kind: 'draft',
      ...day(20 + i * 7, 14, 4),
      tasks: i % 3 === 0 ? 0 : 2,
      empty: i % 3 === 0,
    });
  return specs;
}
