/// <reference types="cypress" />
// Compte, backend RÉEL : inscription, vérification par le lien reçu dans Mailpit, connexion,
// menu compte, déconnexion, rôle insuffisant pour l'administration.

describe("Compte : inscription, vérification, connexion, déconnexion", () => {
  it("parcours complet d'un nouveau bénévole", () => {
    cy.signupApi("compte").then((user) => {
      cy.verifyEmailFromMailpit(user.mail);
      cy.contains("h1", "Adresse e-mail vérifiée").should("be.visible");
      cy.loginUi(user.mail);
      // Page d'arrivée chargée avant d'ouvrir le menu (une navigation referme le menu)
      cy.contains("h2", "À découvrir").should("be.visible");
      cy.get("[data-cy=profile-dropdown]").click();
      cy.get("[data-cy=account-menu]").should("be.visible");
      cy.get("[data-cy=menu-group-volunteer]").should("exist");
      cy.intercept("POST", "**/auth/logout").as("logout");
      cy.get("[data-cy=logout-button]").click();
      // La session n'est fermée côté API qu'à la réponse : jamais de navigation avant
      cy.wait("@logout").its("response.statusCode").should("be.oneOf", [200, 201, 204]);
      cy.location("pathname").should("eq", "/");
      cy.visit("/mes-candidatures");
      cy.location("pathname").should("eq", "/login");
    });
  });

  it("mauvais mot de passe : connexion refusée, aucune session", () => {
    cy.signupApi("mdp").then((user) => {
      cy.visit("/login");
      cy.get("#mail").type(user.mail);
      cy.get("#password").type("Mauvais-mot-de-passe-1", { log: false });
      cy.get('button[type="submit"]').click();
      cy.location("pathname").should("eq", "/login");
      cy.get("[data-cy=login-error]").should("contain", "Email ou mot de passe incorrect");
    });
  });

  it("bénévole : l'administration redirige vers l'accueil", () => {
    cy.verifiedSession("nonadmin");
    cy.visit("/admin");
    cy.location("pathname").should("eq", "/");
  });
});
