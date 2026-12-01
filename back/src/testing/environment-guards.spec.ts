import {
  E2E_DATABASE,
  INTEGRATION_DATABASE,
  databaseErrors,
  databaseName,
  databaseUser,
  mailErrors,
} from './environment-guards';
import integrationGlobalSetup from './integration-global-setup';

const url = (db: string, user = 'u') =>
  `mysql://${user}:secret@localhost:3310/${db}?connection_limit=5`;

describe('garde-fous des environnements de test', () => {
  it('lit la base et l’utilisateur sans exposer le mot de passe', () => {
    expect(databaseName(url('benevolink_e2e'))).toBe('benevolink_e2e');
    expect(databaseUser(url('x', 'benevolink_e2e'))).toBe('benevolink_e2e');
    expect(databaseName(undefined)).toBeNull();
    expect(databaseName('pas une url')).toBeNull();
  });

  it('n’accepte que la base attendue (jamais la principale ni une autre)', () => {
    expect(databaseErrors(url(E2E_DATABASE), E2E_DATABASE, 'x')).toEqual([]);
    for (const db of ['benevolink', 'benevolink_test', 'benevolink_e2e2', ''])
      expect(databaseErrors(url(db), E2E_DATABASE, 'x')).toHaveLength(1);
    expect(databaseErrors(undefined, INTEGRATION_DATABASE, 'x')).toHaveLength(
      1,
    );
    const [message] = databaseErrors(url('benevolink'), E2E_DATABASE, 'x');
    expect(message).not.toContain('secret');
  });

  it('e-mails : transport désactivé ou Mailpit local seulement', () => {
    expect(mailErrors({}, 'x')).toEqual([]);
    expect(mailErrors({ MAIL_TRANSPORT: 'disabled' }, 'x')).toEqual([]);
    expect(
      mailErrors({ MAIL_TRANSPORT: 'smtp', SMTP_HOST: 'mailpit' }, 'x'),
    ).toEqual([]);
    expect(
      mailErrors(
        { MAIL_TRANSPORT: 'smtp', SMTP_HOST: 'smtp.example.org' },
        'x',
      ),
    ).toHaveLength(1);
    expect(
      mailErrors(
        { MAIL_TRANSPORT: 'smtp', SMTP_HOST: '127.0.0.1', SMTP_USER: 'u' },
        'x',
      ),
    ).toHaveLength(1);
    expect(mailErrors({ MAILPIT_API: 'http://127.0.0.1:8026' }, 'x')).toEqual(
      [],
    );
    expect(
      mailErrors({ MAILPIT_API: 'https://mail.example.org' }, 'x'),
    ).toHaveLength(1);
  });

  it('setup global d’intégration : refuse toute base autre que benevolink_test', () => {
    const saved = { ...process.env };
    try {
      process.env.DATABASE_URL = url('benevolink');
      delete process.env.MAIL_TRANSPORT;
      delete process.env.MAILPIT_API;
      expect(() => integrationGlobalSetup()).toThrow(/benevolink_test/);
      process.env.DATABASE_URL = url(INTEGRATION_DATABASE);
      expect(() => integrationGlobalSetup()).not.toThrow();
      process.env.MAIL_TRANSPORT = 'smtp';
      process.env.SMTP_HOST = 'smtp.example.org';
      expect(() => integrationGlobalSetup()).toThrow(/SMTP_HOST/);
    } finally {
      process.env = saved;
    }
  });
});
