/**
 * Initialisation idempotente du karma (lot 6a) à partir des faits DÉJÀ validés du lot 4
 * (`karma_event` confirmés) et des événements clôturés. Jamais sur la seule existence d'une
 * affectation. Par défaut : simulation (aucune écriture). `--apply` : écrit les mouvements.
 *   npx ts-node -r tsconfig-paths/register src/karma/karma-init.cli.ts [--apply]
 *   (conteneur : node dist/src/karma/karma-init.cli.js [--apply])
 */
import { PrismaService } from 'prisma/prisma.service';
import { ResourceAccessService } from 'src/auth/access/resource-access.service';
import { KarmaService } from './karma.service';

async function main() {
  const apply = process.argv.includes('--apply');
  const prisma = new PrismaService();
  try {
    const karma = new KarmaService(prisma, new ResourceAccessService(prisma));
    const result = await karma.reconcileAll(!apply);
    const count = (list: { origin: string; operation: string }[]) =>
      list.reduce<Record<string, number>>((acc, e) => {
        const key = `${e.origin}/${e.operation}`;
        acc[key] = (acc[key] ?? 0) + 1;
        return acc;
      }, {});
    console.log(
      JSON.stringify(
        {
          mode: apply ? 'apply' : 'dry-run',
          volunteerPairs: result.volunteerPairs,
          endedEvents: result.endedEvents,
          volunteerEntries: count(result.volunteerEntries),
          organizationEntries: count(result.organizationEntries),
        },
        null,
        2,
      ),
    );
  } finally {
    await prisma.$disconnect();
  }
}

void main().catch((error) => {
  console.error(error);
  process.exit(1);
});
