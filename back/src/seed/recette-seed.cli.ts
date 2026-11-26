/**
 * Seed de RECETTE (tests manuels dans le navigateur), reproductible et datée relativement à
 * l'exécution. Sans `--apply` : contrôles des préconditions seulement, aucune écriture.
 *   npx ts-node -r tsconfig-paths/register src/seed/recette-seed.cli.ts [--apply]
 *   (conteneur : node dist/src/seed/recette-seed.cli.js [--apply])
 * Variables : DATABASE_URL, FILE_STORAGE_DIR, SEED_STORAGE_VOLUME (volume prévu pour la base,
 * vérifié par le marqueur `.benevolink-volume`), SEED_PASSWORD (≥ 12, jamais affiché),
 * SEED_REPORT_DIR, SEED_TIMEOUT_MINUTES (90 par défaut), SEED_ALLOW_MAIN (= « benevolink »
 * pour autoriser la base principale). Lancement normal : `ops/recette/reset-recette.ps1`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { PrismaService } from 'prisma/prisma.service';
import { AppModule } from 'src/app.module';
import { SEED_DOMAIN, SeedContext } from './seed-context';
import { runSeed } from './seed-run';

function databaseName(url: string | undefined) {
  if (!url) return null;
  try {
    return decodeURIComponent(new URL(url).pathname.replace(/^\//, '')) || null;
  } catch {
    return null;
  }
}

/** Stockage attendu pour chaque base : jamais le volume de production pour la base de test. */
const STORAGE_FOR: Record<string, string> = {
  benevolink_test: 'benevolink_files_recette',
  benevolink: 'benevolink_files',
};
/** Marqueur écrit par `ops/recette/reset-recette.ps1` à la racine du volume monté. */
export const STORAGE_MARKER = '.benevolink-volume';

/**
 * Stockage isolé VÉRIFIÉ : `FILE_STORAGE_DIR` explicite, `SEED_STORAGE_VOLUME` = volume prévu
 * pour la base, et marqueur présent dans le dossier monté portant ce même nom.
 */
function storageErrors(database: string | null): string[] {
  const dir = process.env.FILE_STORAGE_DIR;
  const volume = process.env.SEED_STORAGE_VOLUME;
  const expected = database ? STORAGE_FOR[database] : undefined;
  if (!dir)
    return ['FILE_STORAGE_DIR non défini (stockage isolé obligatoire).'];
  if (!expected) return [];
  if (volume !== expected)
    return [
      `SEED_STORAGE_VOLUME doit valoir « ${expected} » pour la base ${database} (reçu : « ${volume ?? ''} »).`,
    ];
  const marker = join(resolve(dir), STORAGE_MARKER);
  if (!existsSync(marker))
    return [
      `Marqueur ${STORAGE_MARKER} absent de ${dir} : stockage non vérifié (utiliser reset-recette.ps1).`,
    ];
  const found = readFileSync(marker, 'utf8').trim();
  if (found !== expected)
    return [`Stockage monté = « ${found} », attendu « ${expected} ».`];
  return [];
}

/** Délai maximal (minutes), 90 par défaut. */
function timeoutMinutes() {
  const n = Number(process.env.SEED_TIMEOUT_MINUTES ?? 90);
  return Number.isFinite(n) && n > 0 ? n : 90;
}

/** Contrôles bloquants : base autorisée, migrée, sans compte autre qu'administrateur. */
async function preconditions(apply: boolean) {
  const errors: string[] = [];
  const database = databaseName(process.env.DATABASE_URL);
  const allowed = [
    'benevolink_test',
    ...(process.env.SEED_ALLOW_MAIN === 'benevolink' ? ['benevolink'] : []),
  ];
  if (!database || !allowed.includes(database))
    errors.push(
      `Base « ${database ?? '?'} » refusée : seules ${allowed.join(', ')} sont acceptées (SEED_ALLOW_MAIN=benevolink pour la base principale).`,
    );
  const password = process.env.SEED_PASSWORD ?? '';
  if (password.length < 12)
    errors.push('SEED_PASSWORD absent ou trop court (12 caractères minimum).');
  errors.push(...storageErrors(database));
  if (!process.env.SEED_REPORT_DIR) errors.push('SEED_REPORT_DIR non défini.');
  if (errors.length) return { errors, database, password };

  const prisma = new PrismaService();
  try {
    const [migrated] = await prisma.$queryRaw<{ n: bigint }[]>`
      SELECT COUNT(*) AS n FROM information_schema.tables
      WHERE table_schema = DATABASE() AND table_name = 'image_asset'`;
    if (Number(migrated.n) === 0)
      errors.push('Base non migrée (table image_asset absente).');
    else {
      const others = await prisma.user.count({
        where: { role: { not: 'admin' } },
      });
      if (others > 0)
        errors.push(
          `${others} compte(s) non administrateur(s) présent(s) : la seed exige une base réinitialisée.`,
        );
      const demo = await prisma.user.count({
        where: { mail: { endsWith: `@${SEED_DOMAIN}` } },
      });
      if (demo > 0)
        errors.push(`${demo} compte(s) @${SEED_DOMAIN} déjà présent(s).`);
      const admins = await prisma.user.count({ where: { role: 'admin' } });
      console.log(
        `Préconditions : base ${database}, migrée, ${admins} administrateur(s) conservé(s), mode ${apply ? 'apply' : 'contrôle'}.`,
      );
    }
  } finally {
    await prisma.$disconnect();
  }
  return { errors, database, password };
}

async function main() {
  const apply = process.argv.includes('--apply');
  const { errors, database, password } = await preconditions(apply);
  if (errors.length) {
    for (const e of errors) console.error(`REFUS : ${e}`);
    process.exit(2);
  }
  if (!apply) {
    console.log('Contrôles OK. Relancer avec --apply pour écrire la seed.');
    return;
  }
  // Planificateurs (cycle de vie, outbox, analyses, rappels…) coupés : la seed pilote chaque passage
  process.env.JEST_WORKER_ID = 'recette-seed';
  process.env.SECRET_KEY ??= 'seed-recette-non-utilise';
  process.env.REFRESH_SECRET_KEY ??= 'seed-recette-non-utilise';
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  const started = Date.now();
  const minutes = timeoutMinutes();
  // Arrêt forcé 5 min après l'échéance si une action reste bloquée (transaction annulée par MariaDB)
  setTimeout(
    () => {
      console.error(
        `ARRÊT FORCÉ : délai de ${minutes} min + 5 min dépassé (action bloquée). Base de test à recréer.`,
      );
      process.exit(3);
    },
    (minutes + 5) * 60_000,
  ).unref();
  console.log(`Délai maximal : ${minutes} min (SEED_TIMEOUT_MINUTES).`);
  try {
    const ctx = new SeedContext(
      app,
      app.get(PrismaService),
      process.env.FILE_STORAGE_DIR!,
    );
    ctx.deadline = started + minutes * 60_000;
    const result = await runSeed(
      ctx,
      password,
      process.env.SEED_REPORT_DIR!,
      database!,
    );
    const keep = [
      'user',
      'organization',
      'event',
      'task',
      'task_slot',
      'user_apply_task',
      'task_assign',
      'attendance_record',
      'review',
      'chat_message',
      'notification',
      'badge_award',
      'karma_entry',
      'image_asset',
      'event_media',
    ];
    console.log(
      `\nSEED DE RECETTE TERMINÉE en ${Math.round((Date.now() - started) / 1000)} s — base ${database}`,
    );
    for (const [name, n] of result.counts)
      if (keep.includes(name)) console.log(`  ${name.padEnd(20)} ${n}`);
    console.log(`  actions refusées     ${result.warnings}`);
    console.log(`Rapport : ${result.path}`);
    console.log(
      'Mot de passe des comptes de démonstration : valeur de SEED_PASSWORD (non affichée).',
    );
  } finally {
    await app.close();
  }
}

// Sortie explicite : des clients réseau du contexte Nest (NATS) peuvent garder le processus ouvert
void main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(
      'ÉCHEC de la seed de recette (base de test à recréer avec reset-recette.ps1) :',
    );
    console.error(error);
    process.exit(1);
  });
