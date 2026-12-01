import { defineConfig } from "cypress";

/**
 * Recette de BOUT EN BOUT (aucune réponse d'API simulée) : front Vite + NestJS + MariaDB réels.
 * Cible OBLIGATOIRE : base `benevolink_e2e` et stockage `back/storage/e2e`, jamais `benevolink`.
 * Environnement lancé par `ops/e2e/start-e2e.ps1` (reset + seed, backend :3100, front :5174).
 *   npx cypress run --config-file cypress.e2e-real.config.ts
 * Adresses configurables : E2E_FRONT_URL, E2E_API_URL, E2E_MAILPIT_URL (valeurs par défaut ci-dessous).
 */
const env = (name: string, fallback: string) => process.env[name] || fallback;

export default defineConfig({
  allowCypressEnv: false,
  // Valeurs publiques (jamais de secret ici : le mot de passe passe par cy.env / CYPRESS_SEED_PASSWORD)
  expose: {
    API_URL: env("E2E_API_URL", "http://localhost:3100"),
    MAILPIT_URL: env("E2E_MAILPIT_URL", "http://127.0.0.1:8026"),
  },
  e2e: {
    baseUrl: env("E2E_FRONT_URL", "http://localhost:5174"),
    specPattern: "cypress/e2e-real/**/*.cy.ts",
    supportFile: "cypress/support/e2e-real.ts",
    defaultCommandTimeout: 10000,
    viewportWidth: 1280,
    viewportHeight: 800,
    video: false,
    retries: 0,
  },
});
