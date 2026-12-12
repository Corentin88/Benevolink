/** Configuration de l'envoi d'e-mails, lue dans l'environnement (voir .env.example). */
export interface MailConfig {
  /** `smtp` : envoi réel via SMTP ; `disabled` (défaut) : envois ignorés. */
  transport: 'smtp' | 'disabled';
  host?: string;
  port?: number;
  secure: boolean;
  user?: string;
  password?: string;
  from: string;
  /** URL publique du front, utilisée pour construire les liens des e-mails. */
  appUrl: string;
  /** Délai avant l'unique nouvelle tentative d'envoi (ms). */
  retryDelayMs: number;
}

export const DEFAULT_MAIL_FROM = 'Bénévolink <no-reply@benevolink.local>';

export function readMailConfig(
  env: NodeJS.ProcessEnv = process.env,
): MailConfig {
  const port = Number.parseInt(env.SMTP_PORT ?? '', 10);
  return {
    transport: env.MAIL_TRANSPORT === 'smtp' ? 'smtp' : 'disabled',
    host: env.SMTP_HOST || undefined,
    port: Number.isInteger(port) ? port : undefined,
    secure: env.SMTP_SECURE === 'true',
    user: env.SMTP_USER || undefined,
    password: env.SMTP_PASSWORD || undefined,
    from: env.MAIL_FROM || DEFAULT_MAIL_FROM,
    appUrl: (
      env.APP_URL ||
      env.FRONTEND_URL ||
      'http://localhost:5173'
    ).replace(/\/+$/, ''),
    retryDelayMs: 2000,
  };
}
