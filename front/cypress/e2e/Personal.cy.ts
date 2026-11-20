/// <reference types="cypress" />

// Lot 8 (espace personnel) — tests de RENDU à API simulées (cy.intercept) : ils vérifient l'affichage
// et les interactions des écrans à partir de réponses figées. Ce ne sont PAS des tests de bout en
// bout : les règles métier et les droits réels sont couverts par les tests d'intégration du back.
// Prérequis : routes /mes-favoris, /mes-recherches, /mes-engagements branchées dans App.tsx.

const APP = "http://localhost:5173";

/** Session restaurée au chargement (refresh simulé) pour un bénévole. */
function session(id = 1) {
  // Toute autre requête API : liste vide (évite les redirections 404 de l'intercepteur Axios)
  cy.intercept({ url: "**", resourceType: "xhr" }, { statusCode: 200, body: [] });
  cy.intercept("GET", "**/auth/refresh-token", {
    statusCode: 200,
    body: { accessToken: "token-volunteer", user: { id, role: "volunteer" } },
  });
  cy.intercept("GET", "**/notifications/unread-count", { statusCode: 200, body: { count: 0 } });
}

const eventCard = (id: number, name: string, over: Record<string, unknown> = {}) => ({
  id,
  name,
  status: "published",
  start: "2027-03-12T09:00:00.000Z",
  end: "2027-03-12T16:00:00.000Z",
  timezone: "Europe/Paris",
  organization: { id: 5, name: "Asso Test" },
  types: ["Sport"],
  categories: [],
  city: "Metz",
  distanceKm: null,
  located: true,
  freeSeats: 4,
  hasMissions: true,
  full: false,
  waitlist: false,
  urgency: null,
  image: null,
  favorite: true,
  ...over,
});

describe("Mes favoris (rendu, API simulées)", () => {
  beforeEach(() => {
    session();
  });

  it("trois onglets, historique séparé avec statut et événement indisponible, retrait immédiat", () => {
    let removed = false;
    cy.intercept("GET", "**/favorites/ids", (req) =>
      req.reply({ events: removed ? [2, 99] : [1, 2, 99], slots: [], organizations: [5] }),
    );
    cy.intercept("DELETE", "**/favorites/events/1", (req) => {
      removed = true;
      req.reply({ favorite: false });
    });
    cy.intercept({ method: "GET", pathname: "**/favorites" }, (req) => {
      const { tab, scope } = req.query;
      if (tab === "events" && scope === "history") {
        req.reply({
          items: [
            eventCard(2, "Marché de Noël", { status: "end", favorite: true }),
            { id: 99, name: null, status: "end", unavailable: true },
          ],
          total: 2,
          page: 1,
          pages: 1,
        });
      } else if (tab === "events") {
        req.reply({ items: removed ? [] : [eventCard(1, "Fête du sport")], total: 1, page: 1, pages: 1 });
      } else if (tab === "organizations") {
        req.reply({
          items: [{ id: 5, name: "Asso Test", city: "Metz", verified: true, upcomingEvents: 2, followers: 12 }],
          total: 1,
          page: 1,
          pages: 1,
        });
      } else req.reply({ items: [], total: 0, page: 1, pages: 1 });
    });

    cy.visit(`${APP}/mes-favoris`);
    cy.get('[role="tab"]').should("have.length", 3);
    cy.contains("Fête du sport").should("be.visible");

    // Historique : statut visible, favori indisponible sans lien
    cy.contains("button", "Historique").click();
    cy.contains("Marché de Noël").should("be.visible");
    cy.contains("Terminé").should("exist");
    cy.get('[data-cy="favorite-unavailable"]').within(() => {
      cy.contains("Événement indisponible").should("be.visible");
      cy.get("a").should("not.exist");
    });

    // Retrait immédiat depuis l'onglet « À venir »
    cy.contains("button", "À venir").click();
    cy.get('[data-cy="favorite-button"]').first().click();
    cy.contains("Fête du sport").should("not.exist");
    cy.contains("Aucun événement favori à venir").should("be.visible");
    cy.contains("a", "Rechercher des événements").should("have.attr", "href", "/recherche");

    // Associations suivies
    cy.contains('[role="tab"]', "Associations suivies").click();
    cy.url().should("include", "onglet=associations");
    cy.get('[data-cy="followed-organization"]').within(() => {
      cy.contains("Asso Test").should("have.attr", "href", "/club/5");
      cy.contains("Vérifiée").should("exist");
      cy.contains("2 événements à venir").should("exist");
      cy.contains("12 abonnés").should("exist");
      cy.contains("a", "Voir ses événements").should("have.attr", "href", "/recherche?organizations=5");
      cy.contains("button", "Ne plus suivre").should("be.visible");
    });
  });
});

describe("Mes recherches (rendu, API simulées)", () => {
  const search = (id: number, over: Record<string, unknown> = {}) => ({
    id,
    name: `Recherche ${id}`,
    criteria: { place: "Metz", radius: "20", period: "weekend", categories: "accueil" },
    alert: "daily",
    alertEmail: false,
    newCount: 0,
    createdAt: "2026-11-01T10:00:00.000Z",
    updatedAt: "2026-11-01T10:00:00.000Z",
    version: 3,
    ...over,
  });

  beforeEach(() => {
    session();
  });

  it("résumé lisible, nouveaux résultats, renommage avec version, limite 20/20", () => {
    const list = Array.from({ length: 20 }, (_, i) => search(i + 1, i === 0 ? { newCount: 3 } : {}));
    cy.intercept("GET", "**/saved-searches", { body: list });
    cy.intercept("POST", "**/saved-searches/*/seen", { statusCode: 204, body: {} });
    cy.intercept("PATCH", "**/saved-searches/1", (req) => {
      req.reply({ ...list[0], name: req.body.name, version: 4 });
    }).as("rename");

    cy.visit(`${APP}/mes-recherches`);
    cy.get('[data-cy="saved-count"]').should("have.text", "20/20");
    cy.contains("Limite de 20 recherches atteinte").should("be.visible");
    cy.get('[data-cy="saved-search"]').should("have.length", 20);
    cy.get('[data-cy="saved-search"]').first().within(() => {
      cy.contains("Metz, 20 km").should("exist");
      cy.contains("Ce week-end").should("exist");
      cy.contains("3 nouveaux résultats").should("exist");
      cy.contains("Alerte : Quotidienne").should("exist");
      cy.contains("E-mail : désactivé").should("exist");
      cy.contains("button", "Dupliquer").should("be.disabled");
      cy.contains("a", "Modifier les critères")
        .should("have.attr", "href")
        .and("include", "saved=1");
      cy.contains("button", "Renommer / alerte").click();
    });

    cy.get('[role="dialog"]').within(() => {
      cy.get("input[type=text], input:not([type])").first().clear().type("Ma sortie du week-end");
      cy.get("select").select("Hebdomadaire");
      cy.contains("button", "Enregistrer").click();
    });
    cy.wait("@rename").its("request.body").should((body) => {
      expect(body.name).to.eq("Ma sortie du week-end");
      expect(body.alert).to.eq("weekly");
      expect(body.version).to.eq(3);
    });
    cy.get('[role="dialog"]').should("not.exist");
  });

  it("aucune recherche : état vide avec lien vers la recherche", () => {
    cy.intercept("GET", "**/saved-searches", { body: [] });
    cy.visit(`${APP}/mes-recherches`);
    cy.contains("Aucune recherche enregistrée").should("be.visible");
    cy.get('[data-cy="saved-count"]').should("have.text", "0/20");
  });
});

describe("Mes engagements (rendu, API simulées)", () => {
  const at = (hour: number) => {
    const d = new Date();
    d.setUTCHours(hour, 0, 0, 0);
    return d.toISOString();
  };
  const entry = (key: string, kind: string, hour: number, name: string) => ({
    key,
    kind,
    start: at(hour),
    end: at(hour + 1),
    timezone: "Europe/Paris",
    eventId: 7,
    eventName: name,
    taskName: null,
    slotId: null,
    city: "Metz",
    status: kind,
  });

  beforeEach(() => {
    session();
  });

  it("légende complète, états distincts (icône + texte), export .ics déclenché", () => {
    const kinds = ["assignment", "application", "waitlist", "offer", "reconfirmation", "completed", "cancelled", "favorite"];
    cy.intercept("GET", "**/engagements/calendar?*", {
      body: { items: kinds.map((kind, i) => entry(`k${i}`, kind, 8 + i, `Événement ${kind}`)) },
    }).as("calendar");
    cy.intercept("GET", "**/engagements/calendar.ics", {
      statusCode: 200,
      headers: { "content-type": "text/calendar" },
      body: "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n",
    }).as("ics");

    cy.visit(`${APP}/mes-engagements?vue=agenda`);
    cy.wait("@calendar");
    cy.get('[data-cy="calendar-legend"] li').should("have.length", 8);
    cy.get('[data-cy="calendar-legend"]').within(() => {
      for (const label of [
        "Affectation confirmée",
        "Candidature en attente",
        "Liste d'attente",
        "Proposition de place",
        "Reconfirmation demandée",
        "Terminée",
        "Annulée",
        "Favori",
      ]) {
        cy.contains(label).should("exist");
      }
    });
    cy.get('[data-cy="calendar-entry"]').should("have.length", 8);
    cy.get('[data-cy="calendar-entry"][data-kind="assignment"]')
      .should("have.attr", "href", "/event/7")
      .and("have.attr", "aria-label")
      .and("include", "Affectation confirmée");

    // Favoris : paramètre transmis seulement une fois la case cochée
    cy.contains("label", "Afficher mes favoris").find("input").should("not.be.checked").check();
    cy.wait("@calendar").its("request.url").should("include", "favorites=1");

    cy.contains("missions confirmées").should("exist");
    cy.get('[data-cy="export-ics"]').click();
    cy.wait("@ics");
  });

  it("mobile 320 px : vue mois en pastilles et liste du jour, sans débordement horizontal", () => {
    cy.intercept("GET", "**/engagements/calendar?*", {
      body: { items: [entry("a", "assignment", 9, "Distribution alimentaire")] },
    });
    cy.viewport(320, 700);
    cy.visit(`${APP}/mes-engagements`);
    cy.contains("Mes engagements").should("be.visible");
    cy.get("body").then(($body) => {
      expect($body[0].scrollWidth).to.be.at.most(321);
    });
    cy.contains('[aria-label="Jour sélectionné"] a', "Distribution alimentaire").should("exist");
  });

  it("aucun engagement : message explicite et lien vers la recherche", () => {
    cy.intercept("GET", "**/engagements/calendar?*", { body: { items: [] } });
    cy.visit(`${APP}/mes-engagements?vue=agenda`);
    cy.contains("Aucun engagement sur cette période").should("exist");
  });
});

describe("Paramètres : lieux et préférences (rendu, API simulées)", () => {
  const places = Array.from({ length: 5 }, (_, i) => ({
    id: i + 1,
    name: `Lieu ${i + 1}`,
    label: "Metz (57000)",
    lat: 49.12,
    lng: 6.18,
    radiusKm: 20,
    isPrimary: i === 0,
  }));
  const prefs = {
    missionReminderEmail: true,
    offerReminderEmail: true,
    infoEmail: false,
    infoInApp: true,
    followedPublication: true,
    favoriteSeat: true,
    favoriteChange: true,
    favoriteReminder: false,
    discoveryEmail: false,
  };

  beforeEach(() => {
    session();
    cy.intercept("GET", "**/account", { body: { mail: "benevole@example.org", emailVerified: true, pendingMail: null } });
    cy.intercept("GET", "**/me/places", { body: places });
    cy.intercept("GET", "**/notifications/preferences", { body: prefs });
    cy.intercept("GET", "**/me/discovery-preferences", {
      body: { personalization: true, searchHistory: true, rememberFilters: false, homeSections: null, preferredCategories: [] },
    });
    cy.intercept("GET", "**/discovery/filters", { body: { types: [], domains: [], categories: [{ name: "accueil", label: "Accueil" }], skills: [] } });
    cy.intercept("GET", "**/profil/me/domains", { body: [] });
  });

  it("5 lieux : limite atteinte, plus d'ajout possible, principal signalé", () => {
    cy.visit(`${APP}/parametres#lieux`);
    cy.get("#lieux").within(() => {
      cy.contains("5/5").should("exist");
      cy.contains("Limite de 5 lieux atteinte").should("be.visible");
      cy.contains("button", "Ajouter un lieu").should("not.exist");
      cy.contains("Principal").should("exist");
      cy.contains("jamais d'adresse exacte").should("exist");
    });
  });

  it("préférences : rappel de favori enregistré, historique désactivable avec confirmation", () => {
    cy.intercept("PATCH", "**/notifications/preferences", (req) => req.reply({ ...prefs, ...req.body })).as("prefs");
    cy.intercept("PATCH", "**/me/discovery-preferences", (req) =>
      req.reply({ personalization: true, searchHistory: true, rememberFilters: false, homeSections: null, preferredCategories: [], ...req.body }),
    ).as("discovery");

    cy.visit(`${APP}/parametres`);
    cy.contains("Favoris et associations suivies").should("exist");
    cy.contains("Rappel de favori").scrollIntoView().should("be.visible");
    cy.contains("label", "Rappel de favori").parent().find("input[role=switch]").should("not.be.checked").check();
    cy.wait("@prefs").its("request.body").should("deep.equal", { favoriteReminder: true });

    cy.get("#confidentialite").within(() => {
      cy.contains("jamais enregistrée").should("exist");
      cy.contains("10 dernières recherches, 90 jours").should("exist");
      cy.contains("label", "Historique de recherche").parent().find("input[role=switch]").uncheck({ force: true });
    });
    cy.get('[role="dialog"]').contains("button", "Désactiver et effacer").click();
    cy.wait("@discovery").its("request.body").should("deep.equal", { searchHistory: false });
  });
});
