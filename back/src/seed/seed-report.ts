/**
 * Rapport Markdown de la seed (comptes, associations, scénarios, volumes par table) et bilan
 * console. Le mot de passe n'est jamais écrit.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { localParts } from 'src/discovery/discovery-rules';
import { SEED_DOMAIN, type SeedContext } from './seed-context';
import { ADMIN_ACCOUNTS } from './seed-users';

export async function tableCounts(ctx: SeedContext) {
  const tables = await ctx.prisma.$queryRaw<{ name: string }[]>`
    SELECT table_name AS name FROM information_schema.tables
    WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations'
    ORDER BY table_name`;
  const counts: [string, number][] = [];
  for (const { name } of tables) {
    if (!/^[a-z_]+$/.test(name)) continue;
    const [row] = await ctx.prisma.$queryRawUnsafe<{ n: bigint }[]>(
      `SELECT COUNT(*) AS n FROM \`${name}\``,
    );
    counts.push([name, Number(row.n)]);
  }
  return counts;
}

const stamp = (d: Date) => {
  const p = localParts(d);
  const two = (n: number) => String(n).padStart(2, '0');
  return {
    file: `${p.year}${two(p.month)}${two(p.day)}-${two(p.hour)}${two(p.minute)}`,
    human: `${two(p.day)}/${two(p.month)}/${p.year} ${two(p.hour)}:${two(p.minute)} (Europe/Paris)`,
  };
};

export async function writeReport(
  ctx: SeedContext,
  dir: string,
  database: string,
) {
  const counts = await tableCounts(ctx);
  const s = stamp(ctx.now);
  const lines: string[] = [];
  lines.push(`# Seed de recette Bénévolink — ${s.human}`, '');
  lines.push(
    `Base : \`${database}\`. Dates relatives à l’exécution (rejouer la seed pour les actualiser).`,
    '',
  );
  lines.push(
    '**Mot de passe de tous les comptes de démonstration = valeur de `SEED_PASSWORD` (non écrite ici).**',
  );
  lines.push(
    `Administrateurs FICTIFS : ${ADMIN_ACCOUNTS.map((a) => `\`${a.key}@${SEED_DOMAIN}\``).join(', ')} (aucun compte réel copié).`,
    '',
  );

  lines.push(
    '## Comptes',
    '',
    '| E-mail | Rôles / activités | Scénario |',
    '|---|---|---|',
  );
  for (const u of ctx.users.values())
    lines.push(
      `| ${u.mail} | ${u.roles.join(', ')}${u.verified ? '' : ' (e-mail NON vérifié)'} | ${u.scenario} |`,
    );
  lines.push('');

  lines.push(
    '## Associations',
    '',
    '| Id | Nom | Ville | État |',
    '|---|---|---|---|',
  );
  for (const o of ctx.orgs.values())
    lines.push(`| ${o.id} | ${o.name} | ${o.city} | ${o.state} |`);
  lines.push('');

  lines.push(
    '## Événements clés',
    '',
    '| Id | Clé | Nom | Type | Début |',
    '|---|---|---|---|---|',
  );
  for (const e of ctx.events.filter((x) => !/-\d+$/.test(x.key)))
    lines.push(
      `| ${e.id} | ${e.key} | ${e.name} | ${e.kind} | ${stamp(e.start).human} |`,
    );
  const byKind = new Map<string, number[]>();
  for (const e of ctx.events)
    byKind.set(e.kind, [...(byKind.get(e.kind) ?? []), e.id]);
  lines.push('', 'Identifiants par type :', '');
  for (const [kind, ids] of byKind)
    lines.push(`- **${kind}** : ${ids.join(', ')}`);
  lines.push('');

  lines.push('## Scénarios', '');
  for (const [title, items] of ctx.scenarios) {
    lines.push(`### ${title}`, '');
    for (const item of items) lines.push(`- ${item}`);
    lines.push('');
  }

  lines.push('## Notes techniques', '');
  lines.push(
    '- Faits passés (candidatures, affectations, remplacement de dernière minute, proposition expirée) écrits comme les services l’auraient fait à l’époque ; pointages, karma, badges, fenêtres d’évaluation et clôtures produits par les services réels (cycle de vie, réconciliateurs), pointages datés quelques heures après la fin du créneau.',
  );
  lines.push(
    '- Images, pièces jointes et justificatifs générés localement par la seed : marqués sains sans analyse ClamAV (deux images laissées en quarantaine pour vérifier la reprise par le backend).',
  );
  lines.push(
    '- Planificateurs coupés pendant la seed ; les e-mails créés dans l’outbox par les notifications sont envoyés (ou expirés) par le backend selon sa configuration SMTP.',
  );
  lines.push('');

  if (ctx.warnings.length) {
    lines.push('## Actions refusées pendant la seed', '');
    for (const w of ctx.warnings) lines.push(`- ${w.step} : ${w.message}`);
    lines.push('');
  }

  lines.push('## Volumes par table', '', '| Table | Lignes |', '|---|---|');
  for (const [name, n] of counts) if (n > 0) lines.push(`| ${name} | ${n} |`);
  lines.push('');

  await mkdir(dir, { recursive: true });
  const path = join(dir, `seed-recette-${s.file}.md`);
  await writeFile(path, lines.join('\n'), 'utf8');
  return { path, counts };
}
