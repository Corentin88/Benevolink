/**
 * Exécuté une fois par Jest avant les suites d'intégration (`jest.integration.json`) : refuse de
 * démarrer si la base n'est pas `benevolink_test` ou si un envoi réel d'e-mail est possible.
 * Import relatif seulement (les alias `src/…` ne sont pas résolus dans le setup global).
 */
import {
  INTEGRATION_DATABASE,
  databaseErrors,
  mailErrors,
} from './environment-guards';

export default function integrationGlobalSetup() {
  const errors = [
    ...databaseErrors(
      process.env.DATABASE_URL,
      INTEGRATION_DATABASE,
      'Tests d’intégration',
    ),
    ...mailErrors(process.env, 'Tests d’intégration'),
  ];
  if (errors.length)
    throw new Error(
      `Tests d'intégration refusés :\n- ${errors.join('\n- ')}\n(base attendue dans back/.env.test)`,
    );
}
