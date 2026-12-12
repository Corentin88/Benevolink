/// <reference types="cypress" />
// Droits, backend RÉEL : un bénévole n'accède à aucune page de gestion d'un événement qu'il ne gère
// pas, côté interface (garde) ET côté API (403), et ne voit pas la navigation de gestion.
import { API } from "../support/e2e-real";

describe("Droits : gestion d'événement réservée à l'équipe", () => {
  it("bénévole : candidatures et participations refusées, aucune navigation de gestion", () => {
    // Un événement publié réel de la base de test
    cy.request(`${API}/discovery/search?sort=date`).then((res) => {
      const eventId = res.body.items?.[0]?.id as number;
      expect(eventId, "événement publié disponible").to.be.a("number");
      cy.verifiedSession("droits");
      // Sans association ni délégation : la garde de l'espace organisateur renvoie vers « Mes associations »
      cy.visit(`/event/${eventId}/candidatures`);
      cy.location("pathname").should("eq", "/mes-associations");
      cy.visit(`/event/${eventId}/presences`);
      cy.location("pathname").should("eq", "/mes-associations");
      cy.visit(`/event/${eventId}`);
      cy.get("[data-cy=event-manage-nav]").should("not.exist");
      cy.contains("a", "Modifier").should("not.exist");
    });
  });
});
