import { defineConfig } from "cypress";

/**
 * Recette de BOUT EN BOUT (aucune réponse d'API simulée) : front Vite + NestJS + MariaDB réels.
 * Cible OBLIGATOIRE : base `benevolink_test` et stockage `back/storage/e2e`, jamais `benevolink`.
 * Environnement lancé par `ops/e2e/start-e2e.ps1` (backend :3100, front :5174, Mailpit :8026).
 *   npx cypress run --config-file cypress.e2e-real.config.ts
 */
export default defineConfig({
  allowCypressEnv: false,
  e2e: {
    baseUrl: "http://localhost:5174",
    specPattern: "cypress/e2e-real/**/*.cy.ts",
    supportFile: "cypress/support/e2e-real.ts",
    defaultCommandTimeout: 10000,
    viewportWidth: 1280,
    viewportHeight: 800,
    video: false,
    retries: 0,
  },
});
