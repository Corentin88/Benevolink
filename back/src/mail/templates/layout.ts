/** Types de modèles d'e-mails (journalisés en cas d'échec, sans contenu). */
export type MailTemplateType =
  | 'email_verification'
  | 'password_reset'
  | 'email_change'
  | 'email_change_notice'
  | 'password_changed'
  | 'account_deleted'
  | 'manager_invitation'
  | 'invitation_accepted'
  | 'invitation_declined'
  | 'transfer_requested'
  | 'transfer_accepted'
  | 'transfer_declined'
  | 'organization_suspended'
  | 'organization_unsuspended'
  | 'schedule_change_request'
  | 'engagement_cancelled'
  | 'notification';

/** E-mail prêt à l'envoi : versions HTML et texte brut. */
export interface RenderedMail {
  type: MailTemplateType;
  subject: string;
  html: string;
  text: string;
}

/** Échappe une donnée pour l'insérer dans du HTML (texte ou attribut). */
export function escapeHtml(value: string | number | null | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Paragraphe : fragments de texte et passages mis en évidence (`{ strong }`), tous échappés.
 * Aucune donnée utilisateur n'est jamais insérée en HTML brut.
 */
export type Paragraph = (string | { strong: string })[] | string;

export interface LayoutOptions {
  type: MailTemplateType;
  subject: string;
  /** Titre affiché en tête de la carte. */
  title: string;
  paragraphs: Paragraph[];
  action?: { label: string; url: string };
  /** Mentions discrètes sous le bouton (validité du lien, avertissement…). */
  notes?: Paragraph[];
}

const COLORS = {
  background: '#F8FAF9',
  card: '#FFFFFF',
  text: '#1F2937',
  muted: '#6B7280',
  green: '#166534',
  border: '#E5E7EB',
};

const FONT =
  "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;";

const parts = (p: Paragraph) => (typeof p === 'string' ? [p] : p);

const paragraphHtml = (p: Paragraph) =>
  parts(p)
    .map((part) =>
      typeof part === 'string'
        ? escapeHtml(part)
        : `<strong>${escapeHtml(part.strong)}</strong>`,
    )
    .join('');

const paragraphText = (p: Paragraph) =>
  parts(p)
    .map((part) => (typeof part === 'string' ? part : part.strong))
    .join('');

/** Mise en page commune (styles en ligne, charte Bénévolink) : HTML + texte brut. */
export function renderLayout(options: LayoutOptions): RenderedMail {
  const { type, subject, title, paragraphs, action, notes = [] } = options;

  const body = paragraphs
    .map(
      (p) =>
        `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:${COLORS.text};">${paragraphHtml(p)}</p>`,
    )
    .join('');
  const button = action
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;"><tr><td style="border-radius:8px;background:${COLORS.green};">` +
      `<a href="${escapeHtml(action.url)}" style="display:inline-block;padding:12px 24px;${FONT}font-size:15px;font-weight:600;color:#FFFFFF;text-decoration:none;border-radius:8px;">${escapeHtml(action.label)}</a>` +
      `</td></tr></table>` +
      `<p style="margin:0 0 16px;font-size:13px;line-height:1.5;color:${COLORS.muted};">Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :<br><span style="word-break:break-all;color:${COLORS.green};">${escapeHtml(action.url)}</span></p>`
    : '';
  const notesHtml = notes
    .map(
      (n) =>
        `<p style="margin:0 0 8px;font-size:13px;line-height:1.5;color:${COLORS.muted};">${paragraphHtml(n)}</p>`,
    )
    .join('');

  const html =
    `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>` +
    `<body style="margin:0;padding:0;background:${COLORS.background};${FONT}">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${COLORS.background};padding:32px 16px;"><tr><td align="center">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:${COLORS.card};border:1px solid ${COLORS.border};border-radius:16px;"><tr><td style="padding:32px;${FONT}">` +
    `<p style="margin:0 0 24px;font-size:18px;font-weight:700;color:${COLORS.green};">Bénévolink</p>` +
    `<h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;color:${COLORS.text};">${escapeHtml(title)}</h1>` +
    body +
    button +
    notesHtml +
    `</td></tr></table>` +
    `<p style="margin:16px 0 0;font-size:12px;color:${COLORS.muted};${FONT}">Bénévolink — la plateforme des bénévoles et des associations</p>` +
    `</td></tr></table></body></html>`;

  const text = [
    title,
    '',
    ...paragraphs.flatMap((p) => [paragraphText(p), '']),
    ...(action ? [`${action.label} : ${action.url}`, ''] : []),
    ...notes.map(paragraphText),
    ...(notes.length ? [''] : []),
    '— Bénévolink',
  ].join('\n');

  return { type, subject, html, text };
}
