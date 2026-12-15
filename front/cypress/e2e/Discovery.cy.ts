/// <reference types="cypress" />

// Lot 8 (découverte) — tests de RENDU à API simulées (cy.intercept) : affichage et navigation à partir
// de réponses figées, sans réseau externe (style, tuiles et images interceptés). Ce ne sont PAS des
// tests de bout en bout : filtres, droits et calculs réels sont couverts côté back.
// Prérequis : routes "/recherche" (SearchPage) et accueil branchées dans App.tsx.

const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

const card = (id: number, name: string, extra: Record<string, unknown> = {}) => ({
  id, name, status: "published", start: "2026-12-05T09:00:00.000Z", end: "2026-12-05T17:00:00.000Z", timezone: "Europe/Paris",
  organization: { id: 4, name: "Asso Test" }, types: ["Culture"], categories: ["Accueil et information"],
  city: "Metz", distanceKm: 3.4, located: true, freeSeats: 5, hasMissions: true, full: false, waitlist: false,
  urgency: "urgent", image: null, favorite: false, ...extra,
});

const section = (key: string, title: string, items: unknown[]) => ({
  key, title, kind: "events", items, seeAll: { urgency: "urgent", sort: "date" },
});

/** Visiteur : refresh refusé, API par défaut vide, ressources externes neutralisées. */
function visitor() {
  cy.intercept({ url: "**", resourceType: "xhr" }, { statusCode: 200, body: [] });
  cy.intercept("GET", "**/auth/refresh-token", { statusCode: 401, body: {} });
  cy.intercept("GET", "**/media/**", { statusCode: 200, headers: { "content-type": "image/png" }, body: Cypress.Buffer.from(PIXEL, "base64") });
  cy.intercept("GET", "**/skill_category*", { body: [] });
  cy.intercept("GET", "**/discovery/filters", { body: { types: ["Culture", "Sport"], domains: ["Social"], categories: [{ name: "Accueil et information", label: "Accueil et information" }], skills: [] } });
  cy.intercept("GET", "**/discovery/suggest*", { body: { events: [], organizations: [], missions: [], terms: [] } });
}

/** Style de carte et tuiles : aucun appel réseau externe. */
function mapOffline(styleStatus = 200) {
  cy.intercept("GET", "https://tiles.openfreemap.org/**", { statusCode: styleStatus, body: styleStatus === 200 ? { version: 8, sources: {}, layers: [] } : {} });
}

describe("Accueil visiteur (rendu, API simulées)", () => {
  it("affiche « À découvrir » en onglets, le carrousel et le lien Voir tout", () => {
    visitor();
    mapOffline();
    cy.intercept("GET", "**/discovery/home*", {
      body: {
        sections: [section("urgent", "Besoins urgents", [card(1, "Fête de quartier"), card(2, "Collecte alimentaire")])],
        pending: [], personalized: false, location: { label: null, source: null }, shortcuts: null, nextMission: null, availableSections: [],
      },
    }).as("home");
    cy.viewport(375, 800);
    cy.visit("/");
    cy.wait("@home");
    // Accueil en onglets : la section « urgent » devient l'onglet « Urgents » de « À découvrir »
    cy.contains("h2", "À découvrir").should("be.visible");
    cy.contains("[data-cy=home-tab]", "Urgents").should("have.attr", "aria-selected", "true").and("have.attr", "title", "Besoins urgents");
    cy.get("[data-cy=event-card]").should("have.length", 2);
    cy.contains("Fête de quartier").should("be.visible");
    cy.contains("Urgent").should("exist");
    // aucune barre de défilement horizontale de page
    cy.document().then((doc) => expect(doc.documentElement.scrollWidth).to.be.at.most(doc.documentElement.clientWidth));
    cy.get("[data-cy=carousel-see-all]").first().should("have.attr", "href").and("include", "/recherche?");
  });

  it("le cœur d'un visiteur mène à la connexion", () => {
    visitor();
    cy.intercept("GET", "**/discovery/home*", {
      body: { sections: [section("urgent", "Besoins urgents", [card(1, "Fête de quartier")])], pending: [], personalized: false, location: { label: null, source: null }, shortcuts: null, nextMission: null, availableSections: [] },
    });
    cy.visit("/");
    cy.get("[data-cy=favorite-button]").first().click();
    cy.location("pathname").should("eq", "/login");
  });
});

describe("Recherche (rendu, API simulées)", () => {
  const results = (items: unknown[], extra: Record<string, unknown> = {}) => ({
    mode: "events", total: items.length, page: 1, pageSize: 20, pages: 1, items, unlocated: 0, corrections: [], widen: [], ...extra,
  });

  it("les filtres s'écrivent dans l'URL et s'affichent en puces supprimables", () => {
    visitor();
    mapOffline();
    cy.intercept("GET", "**/discovery/map*", { body: { total: 0, clustered: false, unlocated: 0, points: [], clusters: [] } });
    cy.intercept("GET", "**/discovery/search*", { body: results([card(1, "Fête de quartier")]) }).as("search");
    cy.viewport(1280, 900);
    cy.visit("/recherche?types=Culture&period=week&organizations=4");
    cy.wait("@search").its("request.url").should("include", "types=Culture").and("include", "organizations=4");
    cy.get("[data-cy=result-count]").should("contain", "1 événement");
    cy.get("[data-cy=active-filters]").within(() => {
      cy.contains("Culture").should("exist");
      cy.contains("Cette semaine").should("exist");
    });
    cy.get("[data-cy=active-filters]").contains("button", "Culture").click();
    cy.location("search").should("not.include", "types=");
    cy.location("search").should("include", "period=week");
  });

  it("0 résultat : propose d'élargir la recherche", () => {
    visitor();
    mapOffline();
    cy.intercept("GET", "**/discovery/map*", { body: { total: 0, clustered: false, unlocated: 0, points: [], clusters: [] } });
    cy.intercept("GET", "**/discovery/search*", (req) => {
      req.reply(
        req.url.includes("period=") ?
          results([], { widen: [{ key: "period", label: "Retirer la période", params: { period: null } }] })
          : results([card(2, "Collecte alimentaire")]),
      );
    });
    cy.visit("/recherche?period=today");
    cy.get("[data-cy=no-results]").should("be.visible");
    cy.get("[data-cy=widen]").contains("Retirer la période").click();
    cy.location("search").should("not.include", "period");
    cy.contains("Collecte alimentaire").scrollIntoView().should("be.visible");
  });

  it("la liste reste utilisable quand la carte échoue (style en erreur)", () => {
    visitor();
    mapOffline(500);
    cy.intercept("GET", "**/discovery/map*", { statusCode: 500, body: {} });
    cy.intercept("GET", "**/discovery/search*", { body: results([card(1, "Fête de quartier")]) });
    cy.viewport(1280, 900);
    cy.visit("/recherche");
    cy.contains("Fête de quartier").should("be.visible");
    cy.get("[data-cy=map-unavailable]").should("contain", "La liste des résultats reste utilisable");
  });
});

describe("Fiche événement (rendu, API simulées)", () => {
  const event = {
    id: 9, name: "Festival du livre", description: "Un week-end autour des livres.", status: "published",
    start: "2026-12-05T09:00:00.000Z", end: "2026-12-06T17:00:00.000Z", timezone: "Europe/Paris",
    address: { num: "1", street: "rue A", postal_code: "57000", city: "Metz", country: "France" },
    organization_id: 4, organization_name: "Asso Test", event_domain: ["Culture"], media_association: [],
    task: [], tasks: [], numberOfVolunteer: 0, maxVolunteer: 10, canManage: false,
    practicalInfo: { meal: true, minAge: 16 },
    media: [
      { id: 11, alt: "Stand de livres", width: 1600, height: 900, variants: [400, 800, 1600] },
      { id: 12, alt: null, width: 1600, height: 900, variants: [400, 800, 1600] },
    ],
  };

  beforeEach(() => {
    visitor();
    mapOffline();
    cy.intercept({ method: "GET", url: "**/[Ee]vent/9", resourceType: "xhr" }, { body: event });
    cy.intercept("GET", "**/discovery/events/9/similar", { body: [card(3, "Salon du jeu")] });
  });

  it("affiche galerie, informations pratiques, événements similaires et le partage avec QR code", () => {
    cy.visit("/event/9");
    cy.get("[data-cy=event-gallery]").should("be.visible");
    cy.get("[data-cy=event-gallery] img").first().should("have.attr", "alt", "Stand de livres");
    cy.contains("Repas fourni").scrollIntoView().should("be.visible");
    cy.contains("Âge minimum : 16 ans").scrollIntoView().should("be.visible");
    cy.contains("h2", "Événements similaires").scrollIntoView().should("be.visible");

    cy.get("[data-cy=share-open]").click();
    cy.get("[data-cy=qr-code] svg").should("have.attr", "aria-label").and("include", "Festival du livre");
    cy.contains("a", "WhatsApp").should("have.attr", "href").and("include", "wa.me");
    cy.contains("button", "Copier").should("be.visible");
  });

  it("simule les candidatures d’un visiteur sur les créneaux libres et complets sans envoi", () => {
    const start = "2030-12-05T09:00:00.000Z";
    const end = "2030-12-05T13:00:00.000Z";
    cy.intercept({ method: "GET", url: "**/[Ee]vent/9", resourceType: "xhr" }, {
      body: {
        ...event, start, end, demo: true, demoApplications: 5,
        task: [{
          id: 32, name: "Accueil", description: "Orienter le public", type: "during", status: "in_progress", start, end, skills: [],
          slots: [{ id: 61, start, end: "2030-12-05T11:00:00.000Z", status: "open", capacity: 4, assigned: 2, remaining: 2, waitlist: 0, availability: "open" },
            { id: 62, start: "2030-12-05T11:00:00.000Z", end, status: "open", capacity: 4, assigned: 4, remaining: 0, waitlist: 1, availability: "full" }],
        }],
      },
    });
    cy.intercept("POST", "**/task-slot/**", () => {
      throw new Error("Une candidature simulée a envoyé une requête.");
    });
    cy.visit("/event/9");
    cy.contains("h1", "Festival du livre").should("be.visible");
    cy.contains("Démo").should("be.visible");
    cy.contains("5 candidatures fictives").should("be.visible");
    cy.get("[data-cy=demo-apply]").first().click();
    cy.contains("button", "Lancer la simulation").click();
    cy.get("[data-cy=demo-apply-result]").should("contain", "votre candidature serait acceptée");
    cy.focused().should("have.text", "Fermer");
    cy.get("[role=dialog]").contains("button", "Fermer").click();
    cy.get("[data-cy=demo-apply]").last().click();
    cy.contains("button", "Lancer la simulation").click();
    cy.get("[data-cy=demo-apply-result]").should("contain", "liste d’attente");
  });

  it("agrandit la galerie et navigue au clavier", () => {
    cy.visit("/event/9");
    cy.get("[data-cy=event-gallery]").find("button[aria-label='Agrandir la photo']").click();
    cy.get("[role=dialog]").should("contain", "Photo 1 sur 2");
    cy.get("body").type("{rightarrow}");
    cy.get("[role=dialog]").should("contain", "Photo 2 sur 2");
    cy.get("body").type("{esc}");
    cy.get("[role=dialog]").should("not.exist");
  });

  it("le cœur de l'événement renvoie un visiteur vers la connexion", () => {
    cy.visit("/event/9");
    cy.get("[data-cy=favorite-button]").first().click();
    cy.location("pathname").should("eq", "/login");
  });
});

describe("Fiche association : événements à venir (rendu, API simulées)", () => {
  it("affiche les événements de l'association et le lien vers tous les résultats", () => {
    visitor();
    cy.intercept({ method: "GET", url: "**/club/4", resourceType: "xhr" }, {
      body: {
        id: 4, name: "Asso Test", description: "Association de test", status: "active", verification: "verified",
        myRole: null, domains: ["Culture"], medias: [], address: { city: "Metz", postal_code: "57000", country: "France" },
      },
    });
    cy.intercept("GET", "**/club/4/followers", { body: { followers: 3, following: false } });
    // Réputation hors sujet ici : erreur gérée par sa propre section
    cy.intercept("GET", "**/club/4/re*", { statusCode: 503, body: { message: "indisponible" } });
    cy.intercept("GET", "**/discovery/search*", (req) => {
      expect(req.query.organizations).to.eq("4");
      req.reply({ body: { mode: "events", total: 8, page: 1, pageSize: 6, pages: 2, items: [card(1, "Marché solidaire"), card(2, "Collecte d'hiver")], unlocated: 0, corrections: [], widen: [] } });
    }).as("search");
    cy.visit("/club/4");
    cy.wait("@search");
    cy.get("[data-cy=club-upcoming-events]").within(() => {
      cy.contains("Marché solidaire");
      cy.contains("Collecte d'hiver");
    });
    cy.contains("a", "Voir les 8 événements").should("have.attr", "href", "/recherche?organizations=4");
  });
});
