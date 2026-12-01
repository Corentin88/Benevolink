/**
 * Garde-fous des environnements de test (C1). Règles pures, sans dépendance : utilisées par la
 * configuration Jest d'intégration (`integration-global-setup.ts`) et par la seed de recette.
 *
 *   benevolink       base principale : jamais ciblée par un test, un reset ou une seed
 *   benevolink_test  tests d'intégration du back UNIQUEMENT
 *   benevolink_e2e   seed de recette + recette Cypress de bout en bout
 */

export const INTEGRATION_DATABASE = 'benevolink_test';
export const E2E_DATABASE = 'benevolink_e2e';

/** Serveurs SMTP admis hors production : Mailpit local ou conteneur Mailpit, jamais un relais. */
export const LOCAL_SMTP_HOSTS = [
  '127.0.0.1',
  'localhost',
  '::1',
  'mailpit',
  'benevolink-mailpit-1',
];

/** Nom de la base d'une URL `mysql://…/<base>?…` (null si illisible). */
export function databaseName(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return decodeURIComponent(new URL(url).pathname.replace(/^\//, '')) || null;
  } catch {
    return null;
  }
}

/** Utilisateur MariaDB d'une URL (null si illisible). Jamais le mot de passe. */
export function databaseUser(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return decodeURIComponent(new URL(url).username) || null;
  } catch {
    return null;
  }
}

/** Erreur si l'URL ne cible pas exactement `expected`. */
export function databaseErrors(
  url: string | undefined,
  expected: string,
  context: string,
): string[] {
  const name = databaseName(url);
  if (name === expected) return [];
  return [
    `${context} : base « ${name ?? '?'} » refusée, seule « ${expected} » est autorisée.`,
  ];
}

/** Hôte d'une adresse `http(s)://hôte:port` ou d'un nom d'hôte seul. */
function hostOf(value: string) {
  try {
    return new URL(value).hostname.replace(/^\[|\]$/g, '');
  } catch {
    return value.trim();
  }
}

/**
 * Aucun envoi réel d'e-mail depuis un environnement de test : transport désactivé, ou SMTP vers
 * Mailpit local uniquement ; l'API Mailpit éventuelle doit elle aussi être locale.
 */
export function mailErrors(env: NodeJS.ProcessEnv, context: string): string[] {
  const errors: string[] = [];
  if (env.MAIL_TRANSPORT === 'smtp') {
    const host = (env.SMTP_HOST ?? '').trim().toLowerCase();
    if (!LOCAL_SMTP_HOSTS.includes(host))
      errors.push(
        `${context} : SMTP_HOST « ${host || '?'} » refusé (Mailpit local seulement : ${LOCAL_SMTP_HOSTS.join(', ')}).`,
      );
    if (env.SMTP_USER || env.SMTP_PASSWORD)
      errors.push(
        `${context} : identifiants SMTP définis, refusés (Mailpit local sans authentification).`,
      );
  }
  if (env.MAILPIT_API && !LOCAL_SMTP_HOSTS.includes(hostOf(env.MAILPIT_API)))
    errors.push(`${context} : MAILPIT_API doit pointer vers un Mailpit local.`);
  return errors;
}
