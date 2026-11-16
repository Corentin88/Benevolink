import { Injectable, Logger } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import type { MailConfig } from './mail.config';
import type { RenderedMail } from './templates/layout';

/** Masque une adresse pour les journaux : « corentin@domaine.fr » → « c***@domaine.fr ». */
export function maskEmail(mail: string): string {
  const at = mail.lastIndexOf('@');
  if (at <= 0) return '***';
  return `${mail[0]}***${mail.slice(at)}`;
}

/**
 * Envoi des e-mails transactionnels (nodemailer).
 *
 * - `MAIL_TRANSPORT=disabled` (défaut) : un avertissement unique au démarrage, puis les envois
 *   sont ignorés silencieusement (aucun contenu journalisé).
 * - `send` ne lève jamais d'exception : une nouvelle tentative après un court délai, puis un
 *   avertissement (type de modèle + destinataire masqué, jamais le lien ni le contenu).
 * Les appelants l'invoquent après la persistance métier, sans l'attendre (`void this.mail.send(...)`).
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: Transporter | null;

  constructor(
    private readonly config: MailConfig,
    transporter?: Transporter,
  ) {
    if (config.transport === 'disabled') {
      this.transporter = null;
      this.logger.warn(
        'Envoi d’e-mails désactivé (MAIL_TRANSPORT=disabled) : aucun e-mail ne sera envoyé.',
      );
      return;
    }
    this.transporter =
      transporter ??
      createTransport({
        host: config.host,
        port: config.port,
        secure: config.secure,
        ...(config.user
          ? { auth: { user: config.user, pass: config.password } }
          : {}),
      });
  }

  get enabled(): boolean {
    return this.transporter !== null;
  }

  /** Construit un lien absolu vers le front (APP_URL). */
  appLink(path: string, query?: Record<string, string>): string {
    const url = new URL(`${this.config.appUrl}${path}`);
    for (const [key, value] of Object.entries(query ?? {})) {
      url.searchParams.set(key, value);
    }
    return url.toString();
  }

  /** Envoie un e-mail ; renvoie false si l'envoi a échoué ou est désactivé. Ne lève jamais. */
  async send(to: string, mail: RenderedMail): Promise<boolean> {
    if (!this.transporter) return false;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        await this.transporter.sendMail({
          from: this.config.from,
          to,
          subject: mail.subject,
          text: mail.text,
          html: mail.html,
        });
        return true;
      } catch {
        if (attempt === 1) {
          await new Promise((resolve) =>
            setTimeout(resolve, this.config.retryDelayMs),
          );
        }
      }
    }
    this.logger.warn(
      `E-mail « ${mail.type} » non envoyé à ${maskEmail(to)} après 2 tentatives`,
    );
    return false;
  }
}
