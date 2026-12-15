/**
 * MailService et modèles — tests unitaires. Aucun envoi réel : transport nodemailer
 * `jsonTransport` (sérialisation locale) ou transport simulé.
 */
import { Logger } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import { readMailConfig, type MailConfig } from './mail.config';
import {
  MailDeliveryError,
  MailService,
  mailDomain,
  maskEmail,
  smtpErrorCode,
} from './mail.service';
import {
  emailVerificationMail,
  escapeHtml,
  invitationAnsweredMail,
  managerInvitationMail,
  notificationMail,
  organizationSuspendedMail,
  passwordResetMail,
} from './templates';

const LINK = 'https://app.benevolink.test/verifier-email?token=SECRET_TOKEN';

const config = (overrides: Partial<MailConfig> = {}): MailConfig => ({
  ...readMailConfig({}),
  transport: 'smtp',
  appUrl: 'https://app.benevolink.test',
  retryDelayMs: 1,
  ...overrides,
});

describe('MailService', () => {
  let warn: jest.SpyInstance;

  beforeEach(() => {
    warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
  });
  afterEach(() => warn.mockRestore());

  describe('configuration', () => {
    it('désactivé par défaut ; APP_URL, sinon FRONTEND_URL', () => {
      expect(readMailConfig({}).transport).toBe('disabled');
      expect(
        readMailConfig({ FRONTEND_URL: 'http://front.local/' }).appUrl,
      ).toBe('http://front.local');
      expect(
        readMailConfig({
          APP_URL: 'https://app.example',
          FRONTEND_URL: 'http://front.local',
          MAIL_TRANSPORT: 'smtp',
          SMTP_PORT: '1026',
          SMTP_SECURE: 'true',
        }),
      ).toMatchObject({
        appUrl: 'https://app.example',
        transport: 'smtp',
        port: 1026,
        secure: true,
      });
    });

    it('appLink construit une URL absolue avec paramètres encodés', () => {
      const mail = new MailService(config(), {} as Transporter);
      expect(mail.appLink('/verifier-email', { token: 'a+b/c' })).toBe(
        'https://app.benevolink.test/verifier-email?token=a%2Bb%2Fc',
      );
    });
  });

  describe('transport désactivé', () => {
    it('avertit une seule fois au démarrage puis ignore les envois sans erreur ni contenu journalisé', async () => {
      const mail = new MailService(config({ transport: 'disabled' }));
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).toMatch(/désactivé/);
      await expect(
        mail.send('corentin@domaine.fr', emailVerificationMail({ url: LINK })),
      ).resolves.toBe(false);
      await mail.send('x@domaine.fr', emailVerificationMail({ url: LINK }));
      expect(warn).toHaveBeenCalledTimes(1);
      expect(mail.enabled).toBe(false);
    });
  });

  describe('envoi', () => {
    it('écarte les destinataires fictifs avant toute tentative SMTP', async () => {
      const sendMail = jest.fn();
      const mail = new MailService(config(), {
        sendMail,
      } as unknown as Transporter);
      const message = emailVerificationMail({ url: LINK });
      const recipient = 'participant@DEMO.BENEVOLINK.INVALID';
      await expect(mail.send(recipient, message)).resolves.toBe(false);
      await expect(
        mail.deliver(recipient, message, 'test'),
      ).rejects.toMatchObject({
        code: 'DEMO_RECIPIENT',
      });
      expect(sendMail).not.toHaveBeenCalled();
      expect(warn).not.toHaveBeenCalled();
    });

    it('jsonTransport : expéditeur, destinataire, sujet, HTML et texte', async () => {
      const transporter = createTransport({ jsonTransport: true });
      const sendMail = jest.spyOn(transporter, 'sendMail');
      const mail = new MailService(
        config({ from: 'Bénévolink <no-reply@benevolink.local>' }),
        transporter,
      );
      await expect(
        mail.send('dest@example.org', emailVerificationMail({ url: LINK })),
      ).resolves.toBe(true);
      const info = (await sendMail.mock.results[0].value) as {
        message: string;
      };
      const message = JSON.parse(info.message) as {
        to: { address: string }[];
        subject: string;
        html: string;
        text: string;
      };
      expect(message.to[0].address).toBe('dest@example.org');
      expect(message.subject).toBe('Confirmez votre adresse e-mail');
      expect(message.html).toContain('#166534');
      expect(message.html).toContain(escapeHtml(LINK));
      expect(message.text).toContain(LINK);
      expect(warn).not.toHaveBeenCalled();
    });

    it('une nouvelle tentative après un échec', async () => {
      const sendMail = jest
        .fn()
        .mockRejectedValueOnce(new Error('ECONNREFUSED'))
        .mockResolvedValueOnce({});
      const mail = new MailService(config(), {
        sendMail,
      } as unknown as Transporter);
      await expect(
        mail.send('dest@example.org', emailVerificationMail({ url: LINK })),
      ).resolves.toBe(true);
      expect(sendMail).toHaveBeenCalledTimes(2);
      expect(warn).not.toHaveBeenCalled();
    });

    it('échec définitif : avertissement avec type et destinataire masqué, jamais le lien', async () => {
      const sendMail = jest
        .fn()
        .mockRejectedValue(new Error(`SMTP error ${LINK}`));
      const mail = new MailService(config(), {
        sendMail,
      } as unknown as Transporter);
      await expect(
        mail.send('corentin@domaine.fr', passwordResetMail({ url: LINK })),
      ).resolves.toBe(false);
      expect(sendMail).toHaveBeenCalledTimes(2);
      expect(warn).toHaveBeenCalledTimes(1);
      const logged = String(warn.mock.calls[0][0]);
      expect(logged).toContain('password_reset');
      expect(logged).toContain('c***@domaine.fr');
      expect(logged).not.toContain('corentin');
      expect(logged).not.toContain('SECRET_TOKEN');
      expect(logged).not.toContain('token');
    });
  });

  it('maskEmail', () => {
    expect(maskEmail('corentin@domaine.fr')).toBe('c***@domaine.fr');
    expect(maskEmail('invalide')).toBe('***');
  });
});

describe('Modèles d’e-mails', () => {
  const XSS = '<script>alert("x")</script> & Cie';

  it('échappe systématiquement les données utilisateur dans le HTML', () => {
    const mails = [
      managerInvitationMail({
        organizationName: XSS,
        inviter: { first_name: XSS, last_name: '<b>' },
        hasAccount: true,
        invitationsUrl: 'https://app/invitations',
        signupUrl: 'https://app/choose-signup',
      }),
      invitationAnsweredMail({
        accepted: true,
        organizationName: XSS,
        member: null,
        mail: XSS,
      }),
      organizationSuspendedMail({ organizationName: XSS, reason: XSS }),
      emailVerificationMail({ firstName: XSS, url: LINK }),
    ];
    for (const mail of mails) {
      expect(mail.html).not.toContain('<script>');
      expect(mail.html).not.toContain('<b>');
      expect(mail.html).toContain('&lt;script&gt;');
      // Le texte brut reste lisible
      expect(mail.text).toContain(XSS);
    }
  });

  it('échappe les URL insérées en attribut', () => {
    const mail = emailVerificationMail({ url: 'https://a/?x="><img src=x>' });
    expect(mail.html).not.toContain('"><img');
    expect(mail.html).toContain('&quot;&gt;&lt;img');
  });

  it('mise en page : charte, durée de validité, mention de sécurité', () => {
    const verification = emailVerificationMail({ url: LINK });
    expect(verification.html).toContain('#F8FAF9');
    expect(verification.html).toContain('#1F2937');
    expect(verification.text).toContain('24 heures');
    const reset = passwordResetMail({ url: LINK });
    expect(reset.text).toContain('30 minutes');
    expect(reset.text).toContain('pas à l’origine');
    expect(reset.text).toMatch(/— Bénévolink$/);
  });

  it('invitation : invite à créer un compte si aucun compte n’existe pour l’adresse', () => {
    const noAccount = managerInvitationMail({
      organizationName: 'Asso',
      inviter: null,
      hasAccount: false,
      invitationsUrl: 'https://app/invitations',
      signupUrl: 'https://app/choose-signup',
    });
    expect(noAccount.text).toContain('créez-en un avec cette adresse');
    expect(noAccount.text).toContain('https://app/choose-signup');
  });
});

describe('Lot 5b — envoi unique et e-mail de notification', () => {
  it('deliver : Message-ID stable, une seule tentative, code d’erreur sans donnée personnelle', async () => {
    const sendMail = jest
      .fn()
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(
        Object.assign(new Error('550 user@x.fr refused'), {
          code: 'EENVELOPE',
          responseCode: 550,
        }),
      );
    const service = new MailService(config(), {
      sendMail,
    } as unknown as Transporter);
    const mail = notificationMail({
      title: 'Titre',
      body: 'Corps',
      actionLabel: 'Voir',
      url: 'https://app.benevolink.test/mes-candidatures',
      needsAction: false,
    });
    await service.deliver('a@b.fr', mail, 'outbox-7');
    expect(sendMail.mock.calls[0][0]).toMatchObject({
      to: 'a@b.fr',
      messageId: '<outbox-7@benevolink.local>',
    });
    const error = await service
      .deliver('a@b.fr', mail, 'outbox-8')
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MailDeliveryError);
    expect((error as MailDeliveryError).code).toBe('EENVELOPE:SMTP_550');
    expect(sendMail).toHaveBeenCalledTimes(2);
    expect(smtpErrorCode(new Error('secret@x.fr'))).toBe('SEND_FAILED');
    expect(mailDomain('Asso <contact@asso.org>')).toBe('asso.org');
  });

  it('objet sans retour à la ligne, contenu échappé, version texte', () => {
    const mail = notificationMail({
      firstName: 'Léa',
      title: 'Annulé',
      body: 'Créneau <b>x</b>',
      details: ['Motif : <img src=x>'],
      eventName: 'Fête\r\nBcc: victim@x.fr',
      actionLabel: 'Voir',
      url: 'https://app.benevolink.test/mes-candidatures',
      needsAction: true,
    });
    expect(mail.subject).toBe('Annulé — Fête Bcc: victim@x.fr');
    expect(mail.subject).not.toMatch(/[\r\n]/);
    expect(mail.html).not.toContain('<img');
    expect(mail.html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(mail.text).toContain('Bonjour Léa,');
    expect(mail.text).toContain(
      'Voir : https://app.benevolink.test/mes-candidatures',
    );
  });
});
