import type { Prisma } from 'prisma/generated/prisma/client';
import { PrismaService } from 'prisma/prisma.service';

export class CommandError extends Error {}

export async function runPrivateCommand(
  run: (prisma: PrismaService, args: string[]) => Promise<void>,
) {
  let prisma: PrismaService | undefined;
  try {
    const args = process.argv.slice(2);
    const isolated = args.includes('--local-test');
    const expected = isolated ? 'benevolink_public_demo_test' : 'benevolink';
    const url = new URL(process.env.DATABASE_URL ?? 'mysql://localhost/');
    if (url.protocol !== 'mysql:' || url.pathname !== `/${expected}`)
      throw new CommandError(`La base attendue est ${expected}.`);

    prisma = new PrismaService();
    const [target] = await prisma.$queryRaw<{ name: string }[]>`
      SELECT DATABASE() AS name`;
    if (target?.name !== expected)
      throw new CommandError(`La base connectée doit être ${expected}.`);
    await run(
      prisma,
      args.filter((arg) => arg !== '--local-test'),
    );
  } catch (error) {
    // Prisma et les erreurs de saisie peuvent contenir des identifiants ou des secrets.
    console.error(
      error instanceof CommandError
        ? error.message
        : 'Échec de la commande privée. Vérifiez la connexion et les migrations.',
    );
    process.exitCode = 1;
  } finally {
    if (prisma) await prisma.$disconnect().catch(() => undefined);
  }
}

/** Le verrou de ligne est libéré au commit ou au rollback, y compris si le processus s'arrête. */
export async function lockPrivateCommands(tx: Prisma.TransactionClient) {
  const rows = await tx.$queryRaw<{ id: number }[]>`
    SELECT id FROM public_demo_lock WHERE id = 1 FOR UPDATE`;
  if (rows.length !== 1) throw new CommandError('Verrou des commandes absent.');
}
