/**
 * Référentiels : domaines, compétences publiées (et leurs catégories), catégories de mission et
 * catalogue des badges. Les catégories et badges passent par l'initialisation RÉELLE du lot 6b
 * (`BadgeService.initialize`) : aucune définition écrite à la main.
 */
import { BadgeService } from 'src/badge/badge.service';
import { normalizeSkillName } from 'src/skill/skill-name';
import { normalizeCategory } from 'src/skill_category/mission-categories';
import { DOMAINS, SKILLS } from './seed-data';
import type { SeedContext } from './seed-context';

export async function seedCatalog(ctx: SeedContext) {
  const { prisma } = ctx;
  await prisma.domain.createMany({
    data: DOMAINS.map((name) => ({ name })),
    skipDuplicates: true,
  });

  // Catégories de mission (MISSION_CATEGORIES) + badges du référentiel courant
  const badges = ctx.get(BadgeService);
  const first = await badges.initialize(false, ctx.now);

  // Catégories historiques conservées par la base principale (Restauration, Securité, Service,
  // Nettoyage) : absentes d'une base vierge, ajoutées comme le ferait un administrateur
  for (const name of ['Nettoyage', 'Restauration', 'Securité', 'Service']) {
    const key = normalizeCategory(name);
    const taken = await prisma.skill_category_key.findUnique({
      where: { key },
    });
    if (taken) continue;
    await prisma.skill_category.create({
      data: { name, keys: { create: { key, kind: 'name' } } },
    });
  }

  for (const s of SKILLS) {
    await prisma.skill.upsert({
      where: { name: s.name },
      update: {},
      create: {
        name: s.name,
        normalized_name: normalizeSkillName(s.name),
        status: 'approved',
      },
    });
    await prisma.skill_has_category.createMany({
      data: s.categories.map((c) => ({
        skill_name: s.name,
        skill_Category_name: c,
      })),
      skipDuplicates: true,
    });
  }
  // Compétences proposées par des bénévoles : en attente et refusée (écran admin)
  await prisma.skill.createMany({
    data: [
      { name: 'Origami', normalized_name: 'origami', status: 'pending' },
      { name: 'Jonglage', normalized_name: 'jonglage', status: 'rejected' },
    ],
    skipDuplicates: true,
  });

  // Nouvelles catégories : définitions générées par le passage réel du catalogue (rattrapage)
  const added = await badges.ensureCatalog(ctx.now);
  const definitions = await prisma.badge_definition.count();
  ctx.note(
    'Catalogue',
    `${DOMAINS.length + 1} domaines, ${SKILLS.length} compétences publiées (+1 en attente, +1 refusée), ` +
      `${await prisma.skill_category.count()} catégories de mission, ${definitions} définitions de badges ` +
      `(initialisation 6b : ${first.definitionsCreated}, rattrapage : ${added}).`,
  );

  // Modèles de tâches (administration) : un archivé
  const presets = [
    {
      name: 'Accueil des bénévoles',
      category: 'Accueil et information',
      type: 'before' as const,
    },
    {
      name: 'Tenue de la buvette',
      category: 'Buvette',
      type: 'during' as const,
    },
    { name: 'Rangement final', category: 'Logistique', type: 'after' as const },
    {
      name: 'Ancien modèle de vestiaire',
      category: 'Service',
      type: 'during' as const,
    },
  ];
  for (const [i, p] of presets.entries())
    await prisma.task_preset.create({
      data: {
        name: p.name,
        status: 'in_progress',
        type: p.type,
        number_of_volunteer: 4,
        description: `Modèle de mission « ${p.name} » proposé aux organisateurs.`,
        archived_at: i === 3 ? ctx.now : null,
        taskpreset_skill_category: { create: { skill_CATEGORY: p.category } },
      },
    });
}
