/**
 * Seed de RECETTE (tests manuels et recette Cypress de bout en bout), reproductible et datée
 * relativement à l'exécution. Sans `--apply` : contrôles des préconditions seulement, aucune écriture.
 *   (conteneur : node dist/src/seed/recette-seed.cli.js [--apply])
 * Base autorisée : `benevolink_e2e` UNIQUEMENT (jamais la base principale ni celle des tests
 * d'intégration), vide de tout compte. Variables : DATABASE_URL, FILE_STORAGE_DIR,
 * SEED_STORAGE_ID (identifiant du stockage, vérifié par le marqueur `.benevolink-storage`),
 * SEED_PASSWORD (≥ 12, jamais affiché), SEED_REPORT_DIR, SEED_TIMEOUT_MINUTES (90 par défaut).
 * Lancement normal : `ops/recette/reset-recette.ps1` (appelé par `ops/e2e/start-e2e.ps1`).
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { PrismaService } from 'prisma/prisma.service';
import { AppModule } from 'src/app.module';
import {
  E2E_DATABASE,
  databaseErrors,
  databaseName,
  mailErrors,
} from 'src/testing/environment-guards';
import { SeedContext } from './seed-context';
import { runSeed } from './seed-run';

/** Identifiant attendu du stockage de recette (`back/storage/e2e`, écrit par le reset). */
export const STORAGE_ID = 'benevolink_e2e';
/** Marqueur écrit par `ops/recette/reset-recette.ps1` à la racine du stockage. */
export const STORAGE_MARKER = '.benevolink-storage';

/**
 * Stockage isolé VÉRIFIÉ : `FILE_STORAGE_DIR` explicite, `SEED_STORAGE_ID` attendu et marqueur
 * présent dans ce dossier, portant ce même identifiant.
 */
function storageErrors(): string[] {
  const dir = process.env.FILE_STORAGE_DIR;
  if (!dir)
    return ['FILE_STORAGE_DIR non défini (stockage isolé obligatoire).'];
  if (process.env.SEED_STORAGE_ID !== STORAGE_ID)
    return [
      `SEED_STORAGE_ID doit valoir « ${STORAGE_ID} » (reçu : « ${process.env.SEED_STORAGE_ID ?? ''} »).`,
    ];
  const marker = join(resolve(dir), STORAGE_MARKER);
  if (!existsSync(marker))
    return [
      `Marqueur ${STORAGE_MARKER} absent de ${dir} : stockage non vérifié (utiliser reset-recette.ps1).`,
    ];
  const found = readFileSync(marker, 'utf8').trim();
  if (found !== STORAGE_ID)
    return [`Stockage monté = « ${found} », attendu « ${STORAGE_ID} ».`];
  return [];
}

/** Délai maximal (minutes), 90 par défaut. */
function timeoutMinutes() {
  const n = Number(process.env.SEED_TIMEOUT_MINUTES ?? 90);
  return Number.isFinite(n) && n > 0 ? n : 90;
}

/** Contrôles bloquants : base `benevolink_e2e`, migrée, sans aucun compte, e-mails locaux. */
async function preconditions(apply: boolean) {
  const errors: string[] = [];
  const database = databaseName(process.env.DATABASE_URL);
  errors.push(
    ...databaseErrors(process.env.DATABASE_URL, E2E_DATABASE, 'Seed'),
    ...mailErrors(process.env, 'Seed'),
  );
  const password = process.env.SEED_PASSWORD ?? '';
  if (password.length < 12)
    errors.push('SEED_PASSWORD absent ou trop court (12 caractères minimum).');
  errors.push(...storageErrors());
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
      // Base remise à zéro par le reset : aucun compte, administrateurs compris (fictifs, créés ici)
      const accounts = await prisma.user.count();
      if (accounts > 0)
        errors.push(
          `${accounts} compte(s) présent(s) : la seed exige une base réinitialisée (reset-recette.ps1).`,
        );
      console.log(
        `Préconditions : base ${database}, migrée, vide, mode ${apply ? 'apply' : 'contrôle'}.`,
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
        `ARRÊT FORCÉ : délai de ${minutes} min + 5 min dépassé (action bloquée). Base de recette à recréer (reset-recette.ps1).`,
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

// Sortie explicite : des minuteries ou connexions du contexte Nest peuvent garder le processus ouvert
void main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(
      'ÉCHEC de la seed de recette (base de recette à recréer avec reset-recette.ps1) :',
    );
    console.error(error);
    process.exit(1);
  });
