/// <reference types="cypress" />
// Visiteur, backend RÉEL (benevolink_test) : accueil en onglets, thèmes, recherche, carte, routes
// protégées. Aucune réponse d'API simulée ; seules les tuiles cartographiques externes sont
// neutralisées (ressource tierce hors périmètre).

describe("Visiteur : accueil et découverte", () => {
  beforeEach(() => {
    cy.intercept("GET", "https://tiles.openfreemap.org/**", { statusCode: 200, body: { version: 8, sources: {}, layers: [] } });
  });

  it("accueil : « À découvrir » en onglets, une seule sélection affichée, liens recherche et carte", () => {
    cy.intercept("GET", "**/discovery/home*").as("home");
    cy.visit("/");
    cy.wait("@home").its("response.statusCode").should("eq", 200);
    cy.contains("h2", "À découvrir").should("be.visible");
    cy.get("[data-cy=home-discover] [role=tab]").should("have.length.at.least", 1);
    cy.get("[data-cy=home-discover] [role=tab][aria-selected=true]").should("have.length", 1);
    cy.get("[data-cy=home-discover] [role=tabpanel] [data-cy=event-card], [data-cy=home-discover] [role=tabpanel] [data-cy=mission-card]")
      .should("have.length.at.least", 1);
    // Changement d'onglet au clavier : la sélection suit
    cy.get("[data-cy=home-discover] [role=tab]").then(($tabs) => {
      if ($tabs.length < 2) return;
      cy.wrap($tabs[0]).focus().type("{rightArrow}");
      cy.get("[data-cy=home-discover] [role=tab]").eq(1).should("have.attr", "aria-selected", "true").and("have.focus");
    });
    // Visiteur : aucune zone personnelle
    cy.get("[data-cy=home-personal]").should("not.exist");
    cy.get("[data-cy=home-search-link]").should("have.attr", "href", "/recherche");
    cy.get("[data-cy=home-map-link]").should("have.attr", "href", "/geo-localisation");
  });

  it("accueil mobile : aucune barre de défilement horizontale de page", () => {
    cy.viewport(375, 800);
    cy.visit("/");
    cy.contains("h2", "À découvrir").should("be.visible");
    cy.document().then((doc) => expect(doc.documentElement.scrollWidth).to.be.at.most(doc.documentElement.clientWidth));
  });

  it("thème → recherche complète avec résultats réels", () => {
    cy.visit("/");
    cy.get("[data-cy=home-themes] a").first().click();
    cy.location("pathname").should("eq", "/recherche");
    cy.get("[data-cy=event-card], [data-cy=mission-card], [data-cy=no-results]").should("exist");
  });

  it("recherche texte depuis l'accueil", () => {
    cy.intercept("GET", "**/discovery/search*").as("search");
    cy.visit("/");
    cy.get("input[type=search], input[role=combobox]").first().type("collecte{enter}");
    cy.location("search").should("include", "q=collecte");
    cy.wait("@search").its("response.statusCode").should("eq", 200);
  });

  it("route privée : redirection vers la connexion", () => {
    cy.visit("/mes-candidatures");
    cy.location("pathname").should("eq", "/login");
  });

  it("API : gestion d'un événement refusée sans session (401)", () => {
    cy.request({ url: "http://localhost:3100/event/1/applications", failOnStatusCode: false }).its("status").should("eq", 401);
  });
});
