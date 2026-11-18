/**
 * Initialisation idempotente des badges (lot 6b) : catalogue (badges généraux, paliers par
 * catégorie et domaine du référentiel), classification figée des événements clos, faits de
 * progression et badges déduits des faits DÉJÀ validés du lot 4. Aucune notification.
 * Par défaut : simulation (transaction annulée). `--apply` : écrit.
 *   npx ts-node -r tsconfig-paths/register src/badge/badge-init.cli.ts [--apply]
 *   (conteneur : node dist/src/badge/badge-init.cli.js [--apply])
 */
import { PrismaService } from 'prisma/prisma.service';
import { ResourceAccessService } from 'src/auth/access/resource-access.service';
import { KarmaService } from 'src/karma/karma.service';
import { BadgeService } from './badge.service';

async function main() {
  const apply = process.argv.includes('--apply');
  const prisma = new PrismaService();
  try {
    const access = new ResourceAccessService(prisma);
    const badges = new BadgeService(
      prisma,
      access,
      new KarmaService(prisma, access),
    );
    const result = await badges.initialize(!apply);
    console.log(
      JSON.stringify({ mode: apply ? 'apply' : 'dry-run', ...result }, null, 2),
    );
  } finally {
    await prisma.$disconnect();
  }
}

void main().catch((error) => {
  console.error(error);
  process.exit(1);
});
