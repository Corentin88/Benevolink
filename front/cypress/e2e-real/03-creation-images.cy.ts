/// <reference types="cypress" />
// Organisateur, backend RÉEL : création d'association AVEC logo et couverture, puis d'événement
// AVEC galerie (couverture choisie, réorganisation, texte alternatif), en un seul parcours.
// Les images passent par les vraies routes (droits, quotas, Sharp) ; sans ClamAV joignable depuis
// l'hôte, elles restent en analyse (« quarantined ») : le test vérifie l'envoi, pas la mise en ligne.
import { pngFile } from "../support/e2e-real";

describe("Création avec images en une étape", () => {
  beforeEach(() => {
    cy.fixture("e2e-image.png", null).as("png");
  });

  it("association puis événement, images choisies avant la validation", () => {
    cy.verifiedSession("orga");
    cy.intercept("POST", "**/club/create").as("createClub");
    cy.intercept("POST", "**/club/*/images/*").as("clubImage");

    cy.visit("/club/create");
    cy.get("#club-name").type(`Asso E2E ${Date.now()}`);
    cy.get("#club-description").type("Association créée par la recette de bout en bout pour vérifier le parcours avec images.");
    cy.contains("button", "Sélectionner un ou des domaines").click();
    cy.get("input[type=checkbox]").first().check();
    cy.get("#street").type("1 rue de la Recette");
    cy.get("#city").type("Nancy");
    cy.get("#postal_code").type("54000");
    cy.get("#country").type("France");

    // Logo : choix, aperçu, retrait puis nouveau choix ; couverture : choix
    cy.get("[data-cy=club-logo-pending] input[type=file]").first().selectFile(pngFile("logo-1.png"), { force: true });
    cy.get("[data-cy=club-logo-pending] img[alt^='Aperçu']").scrollIntoView().should("be.visible");
    cy.get("[data-cy=club-logo-pending]").contains("button", "Retirer").click();
    cy.get("[data-cy=club-logo-pending] img").should("not.exist");
    cy.get("[data-cy=club-logo-pending] input[type=file]").first().selectFile(pngFile("logo-2.png"), { force: true });
    cy.get("[data-cy=club-cover-pending] input[type=file]").first().selectFile(pngFile("cover.png"), { force: true });
    cy.get("[data-cy=club-cover-pending] img[alt^='Aperçu']").scrollIntoView().should("be.visible");

    cy.contains("button", "Créer l'association").click();
    cy.wait("@createClub").its("response.statusCode").should("eq", 201);
    cy.wait("@clubImage").its("response.statusCode").should("be.oneOf", [200, 201]);
    cy.wait("@clubImage").its("response.statusCode").should("be.oneOf", [200, 201]);
    cy.location("pathname").should("match", /^\/club\/\d+$/);
    cy.contains("Association créée").should("be.visible");

    // Événement : galerie de 3 photos, la 3e devient couverture, texte alternatif sur la 1re
    cy.intercept("POST", "**/event/*/media").as("media");
    cy.intercept("PATCH", "**/media/*").as("alt");
    cy.contains("a", "Créer un premier événement").click();
    cy.location("pathname").should("eq", "/event/create");
    cy.get("#evt-name").type("Événement E2E avec galerie");
    cy.get("#street").type("2 place de la Recette");
    cy.get("#city").type("Nancy");
    cy.get("#postal_code").type("54000");
    cy.get("#country").type("France");
    cy.get("[data-cy=gallery-pending] input[type=file]")
      .first()
      .selectFile([pngFile("a.png"), pngFile("b.png"), pngFile("c.png")], { force: true });
    cy.get("[data-cy=gallery-pending-item]").should("have.length", 3);
    cy.get("[data-cy=gallery-pending-item]").eq(2).find("button[aria-label*='couverture']").click();
    cy.get("[data-cy=gallery-pending-item]").first().should("contain", "Couverture");
    cy.get("[data-cy=gallery-pending-item]").first().find("input").type("Photo de couverture");
    cy.get("[data-cy=gallery-count]").should("contain", "3/10");

    cy.contains("button", "Enregistrer le brouillon").click();
    cy.wait(["@media", "@media", "@media"]).then((calls) => {
      calls.forEach((c) => expect(c.response?.statusCode).to.be.oneOf([200, 201]));
    });
    cy.wait("@alt").its("response.statusCode").should("eq", 200);
    cy.location("pathname").should("match", /^\/event\/\d+\/edit$/);
    cy.contains("Brouillon enregistré avec 3 photos").should("be.visible");
    cy.get("[data-cy=gallery-manager] [data-cy=gallery-count]").should("contain", "3/10");
    cy.get("[data-cy=event-manage-nav]").within(() => {
      cy.contains("a", "Tâches et créneaux").should("exist");
      cy.contains("a", "Candidatures").should("not.exist"); // brouillon : pas de candidatures
    });
  });

  it("abandon : aucune image envoyée tant que l'association n'est pas créée", () => {
    cy.verifiedSession("abandon");
    cy.intercept("POST", "**/images/**").as("anyImage");
    cy.visit("/club/create");
    cy.get("[data-cy=club-logo-pending] input[type=file]").first().selectFile(pngFile("logo.png"), { force: true });
    cy.get("[data-cy=club-logo-pending] img[alt^='Aperçu']").scrollIntoView().should("be.visible");
    cy.contains("button", "Annuler").click();
    cy.location("pathname").should("eq", "/mes-associations");
    cy.get("@anyImage.all").should("have.length", 0);
  });
});
