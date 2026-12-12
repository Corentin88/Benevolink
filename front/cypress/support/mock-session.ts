/// <reference types="cypress" />

/**
 * Session restaurée au chargement (refresh simulé) pour les tests de RENDU à API simulées.
 * Toute autre requête API répond une liste vide (évite les redirections de l'intercepteur Axios
 * et satisfait les listes attendues par la navigation). Les interceptions propres à un test sont
 * déclarées APRÈS cet appel : Cypress applique en priorité la plus récente.
 */
export function mockSession(role: "volunteer" | "admin" = "volunteer", id = 1) {
  cy.intercept({ url: "**", resourceType: "xhr" }, { statusCode: 200, body: [] });
  cy.intercept("GET", "**/auth/refresh-token", {
    statusCode: 200,
    body: { accessToken: `token-${role}`, user: { id, role } },
  });
  cy.intercept("GET", "**/notifications/unread-count", { statusCode: 200, body: { count: 0 } });
}
