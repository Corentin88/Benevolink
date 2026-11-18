import { renderLayout, type RenderedMail } from './layout';

export { escapeHtml, renderLayout } from './layout';
export type { MailTemplateType, RenderedMail } from './layout';

export type PersonName = {
  first_name?: string | null;
  last_name?: string | null;
} | null;

const greeting = (firstName?: string | null) =>
  firstName ? `Bonjour ${firstName},` : 'Bonjour,';

const personName = (person: PersonName, fallback: string) =>
  [person?.first_name, person?.last_name].filter(Boolean).join(' ') || fallback;

export function emailVerificationMail(params: {
  firstName?: string | null;
  url: string;
}): RenderedMail {
  return renderLayout({
    type: 'email_verification',
    subject: 'Confirmez votre adresse e-mail',
    title: 'Confirmez votre adresse e-mail',
    paragraphs: [
      greeting(params.firstName),
      'Pour sécuriser votre compte Bénévolink et accéder à toutes les fonctionnalités (création d’association, gestion d’équipe), confirmez votre adresse e-mail.',
    ],
    action: { label: 'Confirmer mon adresse', url: params.url },
    notes: [
      'Ce lien est valable 24 heures et ne peut être utilisé qu’une seule fois.',
      'Si vous n’avez pas créé de compte sur Bénévolink, ignorez cet e-mail.',
    ],
  });
}

export function passwordResetMail(params: {
  firstName?: string | null;
  url: string;
}): RenderedMail {
  return renderLayout({
    type: 'password_reset',
    subject: 'Réinitialisation de votre mot de passe',
    title: 'Réinitialisez votre mot de passe',
    paragraphs: [
      greeting(params.firstName),
      'Une demande de réinitialisation du mot de passe de votre compte Bénévolink a été effectuée.',
    ],
    action: { label: 'Choisir un nouveau mot de passe', url: params.url },
    notes: [
      'Ce lien est valable 30 minutes et ne peut être utilisé qu’une seule fois. Toutes vos sessions seront ensuite déconnectées.',
      'Si vous n’êtes pas à l’origine de cette demande, ignorez cet e-mail : votre mot de passe reste inchangé.',
    ],
  });
}

export function emailChangeMail(params: {
  firstName?: string | null;
  url: string;
}): RenderedMail {
  return renderLayout({
    type: 'email_change',
    subject: 'Confirmez votre nouvelle adresse e-mail',
    title: 'Confirmez votre nouvelle adresse',
    paragraphs: [
      greeting(params.firstName),
      'Vous avez demandé à utiliser cette adresse pour votre compte Bénévolink. Elle ne remplacera l’adresse actuelle qu’après confirmation.',
    ],
    action: { label: 'Confirmer cette adresse', url: params.url },
    notes: [
      'Ce lien est valable 24 heures et ne peut être utilisé qu’une seule fois.',
      'Si vous n’êtes pas à l’origine de cette demande, ignorez cet e-mail : aucun changement ne sera effectué.',
    ],
  });
}

export function emailChangeNoticeMail(params: {
  firstName?: string | null;
}): RenderedMail {
  return renderLayout({
    type: 'email_change_notice',
    subject: 'Demande de changement d’adresse e-mail',
    title: 'Changement d’adresse demandé',
    paragraphs: [
      greeting(params.firstName),
      'Une demande de changement de l’adresse e-mail de votre compte Bénévolink vient d’être effectuée. Votre adresse actuelle reste active tant que la nouvelle n’est pas confirmée.',
    ],
    notes: [
      'Si vous n’êtes pas à l’origine de cette demande, modifiez votre mot de passe et annulez le changement depuis les paramètres de votre compte.',
    ],
  });
}

export function passwordChangedMail(params: {
  firstName?: string | null;
}): RenderedMail {
  return renderLayout({
    type: 'password_changed',
    subject: 'Votre mot de passe a été modifié',
    title: 'Mot de passe modifié',
    paragraphs: [
      greeting(params.firstName),
      'Le mot de passe de votre compte Bénévolink vient d’être modifié. Vos autres sessions ont été déconnectées.',
    ],
    notes: [
      'Si vous n’êtes pas à l’origine de ce changement, utilisez « Mot de passe oublié » sur la page de connexion pour reprendre la main sur votre compte.',
    ],
  });
}
export function accountDeletedMail(params: {
  firstName?: string | null;
}): RenderedMail {
  return renderLayout({
    type: 'account_deleted',
    subject: 'Votre compte Bénévolink a été supprimé',
    title: 'Compte supprimé',
    paragraphs: [
      greeting(params.firstName),
      'Votre compte Bénévolink a été supprimé. Vos données personnelles (profil, coordonnées, compétences, centres d’intérêt) ont été effacées et vous ne pouvez plus vous connecter.',
      'L’historique de vos missions passées est conservé de façon anonyme pour les associations concernées.',
    ],
    notes: [
      'Cet e-mail est le dernier envoyé à cette adresse. Vous pouvez recréer un compte à tout moment.',
      'Si vous n’êtes pas à l’origine de cette suppression, contactez l’équipe Bénévolink.',
    ],
  });
}
export function managerInvitationMail(params: {
  organizationName: string;
  inviter: PersonName;
  hasAccount: boolean;
  invitationsUrl: string;
  signupUrl: string;
}): RenderedMail {
  const inviter = personName(params.inviter, 'Le propriétaire');
  return renderLayout({
    type: 'manager_invitation',
    subject: `Invitation à gérer « ${params.organizationName} »`,
    title: 'Vous êtes invité(e) à rejoindre une association',
    paragraphs: [
      'Bonjour,',
      [
        `${inviter} vous invite à devenir gestionnaire de l’association `,
        { strong: params.organizationName },
        ' sur Bénévolink.',
      ],
      params.hasAccount
        ? 'Connectez-vous avec cette adresse e-mail pour accepter ou refuser l’invitation.'
        : 'Vous n’avez pas encore de compte : créez-en un avec cette adresse e-mail, confirmez-la, puis retrouvez l’invitation dans votre espace (rubrique Invitations).',
    ],
    action: params.hasAccount
      ? { label: 'Voir mes invitations', url: params.invitationsUrl }
      : { label: 'Créer mon compte', url: params.signupUrl },
    notes: [
      'L’invitation expire au bout de 7 jours. Si vous ne connaissez pas cette association, ignorez cet e-mail.',
    ],
  });
}

export function invitationAnsweredMail(params: {
  accepted: boolean;
  organizationName: string;
  member: PersonName;
  mail: string;
}): RenderedMail {
  const who = personName(params.member, params.mail);
  return renderLayout({
    type: params.accepted ? 'invitation_accepted' : 'invitation_declined',
    subject: params.accepted
      ? `Invitation acceptée — ${params.organizationName}`
      : `Invitation refusée — ${params.organizationName}`,
    title: params.accepted ? 'Invitation acceptée' : 'Invitation refusée',
    paragraphs: [
      'Bonjour,',
      params.accepted
        ? [
            { strong: who },
            ' a accepté votre invitation et devient gestionnaire de ',
            { strong: params.organizationName },
            '.',
          ]
        : [
            { strong: who },
            ' a refusé votre invitation à gérer ',
            { strong: params.organizationName },
            '.',
          ],
    ],
  });
}

export function transferRequestedMail(params: {
  organizationName: string;
  from: PersonName;
  invitationsUrl: string;
}): RenderedMail {
  const from = personName(params.from, 'Le propriétaire');
  return renderLayout({
    type: 'transfer_requested',
    subject: `Transfert de propriété — ${params.organizationName}`,
    title: 'Demande de transfert de propriété',
    paragraphs: [
      'Bonjour,',
      [
        `${from} souhaite vous transférer la propriété de l’association `,
        { strong: params.organizationName },
        '.',
      ],
      'Si vous acceptez, vous en deviendrez propriétaire et l’actuel propriétaire restera gestionnaire.',
    ],
    action: { label: 'Répondre à la demande', url: params.invitationsUrl },
  });
}

export function transferAnsweredMail(params: {
  accepted: boolean;
  organizationName: string;
  to: PersonName;
}): RenderedMail {
  const to = personName(params.to, 'Le destinataire');
  return renderLayout({
    type: params.accepted ? 'transfer_accepted' : 'transfer_declined',
    subject: params.accepted
      ? `Transfert accepté — ${params.organizationName}`
      : `Transfert refusé — ${params.organizationName}`,
    title: params.accepted
      ? 'Transfert de propriété accepté'
      : 'Transfert de propriété refusé',
    paragraphs: [
      'Bonjour,',
      params.accepted
        ? [
            { strong: to },
            ' a accepté de devenir propriétaire de ',
            { strong: params.organizationName },
            '. Vous restez gestionnaire de l’association.',
          ]
        : [
            { strong: to },
            ' a refusé le transfert de propriété de ',
            { strong: params.organizationName },
            '. Vous en restez propriétaire.',
          ],
    ],
  });
}

export function organizationSuspendedMail(params: {
  organizationName: string;
  reason: string;
}): RenderedMail {
  return renderLayout({
    type: 'organization_suspended',
    subject: `Association suspendue — ${params.organizationName}`,
    title: 'Votre association a été suspendue',
    paragraphs: [
      'Bonjour,',
      [
        'L’administration de Bénévolink a suspendu l’association ',
        { strong: params.organizationName },
        '. Elle n’est plus visible du public et ne peut plus être modifiée.',
      ],
      ['Motif : ', { strong: params.reason }],
      'Pour toute question, contactez l’administration de la plateforme.',
    ],
  });
}

export function organizationUnsuspendedMail(params: {
  organizationName: string;
}): RenderedMail {
  return renderLayout({
    type: 'organization_unsuspended',
    subject: `Suspension levée — ${params.organizationName}`,
    title: 'La suspension de votre association est levée',
    paragraphs: [
      'Bonjour,',
      [
        'L’association ',
        { strong: params.organizationName },
        ' est de nouveau active et visible sur Bénévolink.',
      ],
    ],
  });
}

/** Plage horaire lisible dans le fuseau de l'événement (ex. « samedi 12 décembre, 09:00 – 12:00 »). */
export function formatPeriod(start: Date, end: Date, timeZone: string): string {
  const day = new Intl.DateTimeFormat('fr-FR', {
    timeZone,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const time = new Intl.DateTimeFormat('fr-FR', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
  });
  const sameDay = day.format(start) === day.format(end);
  return sameDay
    ? `${day.format(start)}, ${time.format(start)} – ${time.format(end)}`
    : `${day.format(start)} ${time.format(start)} – ${day.format(end)} ${time.format(end)}`;
}

/** Date et heure lisibles dans le fuseau de l'événement (ex. « samedi 12 décembre 2026 à 09:00 »). */
export function formatInstant(date: Date, timeZone: string): string {
  const day = new Intl.DateTimeFormat('fr-FR', {
    timeZone,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const time = new Intl.DateTimeFormat('fr-FR', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
  });
  return `${day.format(date)} à ${time.format(date)}`;
}

/** Changement d'horaire d'une mission : reconfirmation demandée (BL-EVT-03). */
export function scheduleChangeRequestMail(params: {
  firstName?: string | null;
  eventName: string;
  taskName: string;
  previous: string;
  proposed: string;
  reason: string;
  url: string;
}): RenderedMail {
  return renderLayout({
    type: 'schedule_change_request',
    subject: `Nouvel horaire à confirmer — ${params.eventName}`,
    title: 'Un horaire de votre mission a changé',
    paragraphs: [
      greeting(params.firstName),
      [
        'L’organisateur de ',
        { strong: params.eventName },
        ' a modifié l’horaire de la mission ',
        { strong: params.taskName },
        '.',
      ],
      ['Horaire accepté : ', { strong: params.previous }],
      ['Nouvel horaire proposé : ', { strong: params.proposed }],
      ['Motif : ', { strong: params.reason }],
      'Votre place est conservée en attendant votre réponse. Indiquez si le nouvel horaire vous convient.',
    ],
    action: { label: 'Répondre', url: params.url },
    notes: [
      'Sans réponse avant le début du créneau, votre participation sera annulée : votre silence ne vaut pas accord.',
    ],
  });
}

/** Mission ou candidature annulée par l'organisateur (créneau ou événement annulé, BL-EVT-04). */
export function engagementCancelledMail(params: {
  firstName?: string | null;
  eventName: string;
  taskName: string;
  period: string;
  reason: string;
  scope: 'slot' | 'event';
}): RenderedMail {
  return renderLayout({
    type: 'engagement_cancelled',
    subject: `${params.scope === 'event' ? 'Événement annulé' : 'Créneau annulé'} — ${params.eventName}`,
    title:
      params.scope === 'event'
        ? 'Un événement a été annulé'
        : 'Un créneau de votre mission a été annulé',
    paragraphs: [
      greeting(params.firstName),
      [
        params.scope === 'event' ? 'L’événement ' : 'Le créneau de la mission ',
        {
          strong: params.scope === 'event' ? params.eventName : params.taskName,
        },
        params.scope === 'event'
          ? ' a été annulé par son organisateur.'
          : ` (${params.eventName}) a été annulé par l’organisateur.`,
      ],
      ['Créneau concerné : ', { strong: params.period }],
      ['Motif : ', { strong: params.reason }],
      'Votre participation à ce créneau est annulée. Merci pour votre engagement.',
    ],
  });
}

/**
 * E-mail d'une notification (lot 5b) : même titre, même texte et même page que la notification
 * interne. Aucun jeton, aucune pièce jointe ; toutes les données sont échappées par la mise en page.
 */
export function notificationMail(params: {
  firstName?: string | null;
  title: string;
  body: string;
  details?: string[];
  eventName?: string | null;
  actionLabel: string;
  url: string;
  needsAction: boolean;
}): RenderedMail {
  const subject = params.eventName
    ? `${params.title} — ${params.eventName}`
    : params.title;
  return renderLayout({
    type: 'notification',
    // Jamais de retour à la ligne dans un en-tête
    subject: subject.replace(/[\r\n\t]+/g, ' ').slice(0, 200),
    title: params.title,
    paragraphs: [
      greeting(params.firstName),
      params.body,
      ...(params.details ?? []),
    ],
    action: { label: params.actionLabel, url: params.url },
    notes: [
      params.needsAction
        ? 'Une action de votre part est attendue : connectez-vous à Bénévolink pour répondre.'
        : 'Retrouvez le détail dans votre espace Bénévolink.',
      'Cet e-mail ne contient aucune pièce jointe. Pour votre sécurité, ne communiquez jamais votre mot de passe.',
    ],
  });
}
