/// <reference types="cypress" />

// Non-régression : la navbar ne doit pas relancer /auth/refresh-token à chaque nouveau jeton.
// Toutes les requêtes vers l'API sont simulées (cy.intercept) : aucun backend ni base de données requis.
describe("refresh token de la navbar", () => {
  it("ne relance pas de refresh après la connexion", () => {
    let refreshCalls = 0;
    let loggedIn = false;

    // Toute autre requête API : réponse vide (évite les redirections 404 de l'intercepteur Axios)
    cy.intercept({ url: "**", resourceType: "xhr" }, { statusCode: 200, body: {} });

    // Avant connexion : pas de session. Après : chaque appel émettrait un jeton différent.
    cy.intercept("GET", "**/auth/refresh-token", (req) => {
      if (!loggedIn) {
        req.reply({ statusCode: 401, body: {} });
        return;
      }
      refreshCalls += 1;
      req.reply({
        statusCode: 200,
        body: {
          accessToken: `token-refresh-${refreshCalls}`,
          user: { id: 1, role: "volunteer" },
        },
      });
    });

    cy.intercept("POST", "**/auth/login", (req) => {
      loggedIn = true;
      req.reply({
        statusCode: 201,
        body: { accessToken: "token-login", user: { id: 1, role: "volunteer" } },
      });
    }).as("login");

    cy.viewport(1280, 800);
    cy.visit("http://localhost:5173/login");
    cy.get('input[name="mail"]').type("john.doe@example.com");
    cy.get('input[name="password"]').type("Password123!");
    cy.get('button[type="submit"]').contains("Se connecter").click();
    cy.wait("@login");
    cy.location("pathname").should("eq", "/");
    cy.get('[data-cy="profile-dropdown"]').should("exist");

    // Laisse le temps à une éventuelle boucle de se manifester
    cy.wait(2000).then(() => {
      expect(refreshCalls, "appels à /auth/refresh-token après connexion").to.eq(0);
    });
  });
});
