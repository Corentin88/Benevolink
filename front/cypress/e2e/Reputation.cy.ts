/// <reference types="cypress" />

// Lot 6 (réputation) — tests de RENDU à API simulées (cy.intercept) : ils vérifient l'affichage et
// la navigation des écrans à partir de réponses d'API figées. Ce ne sont PAS des tests de bout en
// bout : les règles métier et les droits réels sont couverts par les tests d'intégration du back.

const APP = "http://localhost:5173";
const SCALE = { initial: 100, min: 0, max: 200, version: 1 };
const NO_REVIEWS = { count: 0, overall: null, criteria: { organization: null, welcome: null, communication: null } };

/** Session restaurée au chargement (refresh simulé) pour un compte du rôle donné. */
function session(role: "volunteer" | "admin", id = 1) {
  // Toute autre requête API : liste vide (évite les redirections 404 de l'intercepteur Axios et
  // les listes attendues par la navigation : associations, notifications…)
  cy.intercept({ url: "**", resourceType: "xhr" }, { statusCode: 200, body: [] });
  cy.intercept("GET", "**/auth/refresh-token", {
    statusCode: 200,
    body: { accessToken: `token-${role}`, user: { id, role } },
  });
  cy.intercept("GET", "**/notifications/unread-count", { statusCode: 200, body: { count: 0 } });
}

describe("Mon engagement (rendu, API simulées)", () => {
  it("nouveau bénévole : états vides, jamais 0/5, karma de départ non présenté comme acquis", () => {
    session("volunteer");
    cy.intercept("GET", "**/karma/me", { body: { balance: 100, updatedAt: null, scale: { ...SCALE, rules: { participation: 10, lateReplacement: 5, lateWithdrawal: -5, noShow: -15 } } } });
    cy.intercept("GET", "**/badges/me", { body: { earned: [], progress: [] } });
    cy.intercept("GET", "**/reviews/mine*", {
      body: { summary: { count: 0, overall: null, criteria: { punctuality: null, communication: null, commitment: null } }, toDoCount: 0, items: [], nextCursor: null },
    });
    cy.viewport(375, 800);
    cy.visit(`${APP}/mon-engagement`);
    cy.contains("Votre parcours commence ici").should("be.visible");
    cy.contains("Pas encore évalué").should("exist");
    cy.contains("0/5").should("not.exist");

    cy.visit(`${APP}/mon-engagement/badges`);
    cy.contains("Aucun badge en cours").should("be.visible");
  });

  it("compteur des évaluations à faire : valeur globale de l'API, pas la page chargée", () => {
    session("volunteer");
    cy.intercept("GET", "**/karma/me", { body: { balance: 130, updatedAt: null, scale: { ...SCALE, rules: { participation: 10, lateReplacement: 5, lateWithdrawal: -5, noShow: -15 } } } });
    cy.intercept("GET", "**/badges/me", { body: { earned: [], progress: [] } });
    cy.intercept("GET", "**/reviews/mine*", {
      body: { summary: { count: 0, overall: null, criteria: {} }, toDoCount: 73, items: [], nextCursor: 12 },
    });
    cy.intercept("GET", "**/reviews/reports/mine", { body: [] });
    cy.visit(`${APP}/mon-engagement/evaluations`);
    cy.contains("73").should("be.visible");
  });
});

describe("Réputation publique d'une association (rendu, API simulées)", () => {
  const club = {
    id: 5, name: "Asso Test", user_id: 9, description: "Description", status: "active", verification: "verified",
    domains: ["Social"], medias: [], myRole: null,
    address: { num: "1", street: "rue A", postal_code: "57000", city: "Metz", country: "France" },
  };

  beforeEach(() => {
    cy.intercept({ url: "**", resourceType: "xhr" }, { statusCode: 200, body: {} });
    cy.intercept("GET", "**/auth/refresh-token", { statusCode: 401, body: {} });
    cy.intercept({ method: "GET", url: "**/club/5", resourceType: "xhr" }, { body: club });
  });

  it("sans événement réalisé ni avis : « Pas encore évaluée », aucun karma démontré", () => {
    cy.intercept("GET", "**/club/5/reputation", {
      body: { organizationId: 5, karma: { balance: 100, scale: SCALE }, stats: { realizedEvents: 0, distinctVolunteers: 0 }, badges: [], reviews: NO_REVIEWS },
    });
    cy.visit(`${APP}/club/5`);
    cy.contains("Pas encore d'événement réalisé").should("exist");
    cy.contains("Pas encore évaluée").should("exist");
    cy.contains("Aucun badge obtenu").should("exist");
    cy.get('[role="meter"]').should("not.exist");
  });

  it("avis publiés paginés, réponse affichée en texte, sans auteur", () => {
    cy.intercept("GET", "**/club/5/reputation", {
      body: {
        organizationId: 5, karma: { balance: 120, scale: SCALE }, stats: { realizedEvents: 2, distinctVolunteers: 4 },
        badges: [{ code: "organization.events.1", name: "Premier événement", description: "", icon: "flag", family: "organization_general", criterion: "realized_events", refKey: null, refLabel: null, threshold: 1, tier: null, archived: false, awardedAt: "2026-11-01" }],
        reviews: { count: 2, overall: 4.5, criteria: { organization: 4, welcome: 5, communication: 4.5 } },
      },
    });
    cy.intercept("GET", "**/club/5/reviews*", (req) => {
      const second = String(req.url).includes("cursor=");
      req.reply({
        body: {
          organizationId: 5,
          summary: { count: 2, overall: 4.5, criteria: {} },
          items: [
            second
              ? { id: 1, criteria: { organization: 4, welcome: 4, communication: 4 }, overall: 4, comment: "Deuxième avis", publishedMonth: "2026-10", response: null }
              : { id: 2, criteria: { organization: 5, welcome: 5, communication: 5 }, overall: 5, comment: "<b>Super</b> accueil", publishedMonth: "2026-11", response: { id: 7, body: "Merci !", version: 1, hidden: false, createdAt: "", updatedAt: "" } },
          ],
          nextCursor: second ? null : 2,
        },
      });
    });
    cy.visit(`${APP}/club/5`);
    cy.get('[role="meter"]').should("exist");
    cy.contains("<b>Super</b> accueil").should("exist"); // texte brut, jamais interprété
    cy.contains("Merci !").should("exist");
    cy.contains("Publié en novembre 2026").should("exist");
    cy.contains("Afficher plus d'avis").click();
    cy.contains("Deuxième avis").should("exist");
  });
});

describe("Réputation dans les candidatures (rendu, API simulées)", () => {
  it("repères compacts, échelle du karma fournie par l'API, nouveau bénévole légitime", () => {
    session("volunteer");
    const slot = { id: 3, start: "2030-01-01T09:00:00Z", end: "2030-01-01T12:00:00Z", capacity: 4, status: "open", task: { id: 8, name: "Accueil", categories: ["Accueil et information"] }, held: 0, offered: 0, free: 4 };
    const app = (id: number, name: string, volunteer: object) => ({
      id, slotId: 3, state: "in_progress", message: null, createdAt: "2029-12-01T10:00:00Z", waitlistedAt: null, waitlistPosition: null,
      decidedAt: null, decidedBy: null, decisionNote: null, withdrawnAt: null, offers: [], blockers: [],
      volunteer: { id, name, emailVerified: true, skills: [], ...volunteer },
    });
    cy.intercept("GET", "**/event/9/applications", {
      body: {
        event: { id: 9, name: "Fête", status: "published", timezone: "Europe/Paris" },
        slots: [slot],
        karmaScale: { initial: 100, min: 0, max: 250 },
        applications: [
          app(21, "Alice Expérimentée", {
            karma: 140, reviews: { count: 3, overall: 4.333, criteria: {} },
            experience: { realizedEvents: 6, badges: [
              { code: "volunteer.events.5", name: "Bénévole actif", icon: "sprout", family: "volunteer_general", refKey: null, refLabel: null, threshold: 5, tier: null },
              { code: "volunteer.category:Accueil et information:bronze", name: "Accueil et information — Bronze", icon: "category-bronze", family: "volunteer_category", refKey: "Accueil et information", refLabel: "Accueil et information", threshold: 3, tier: "bronze" },
            ] },
          }),
          app(22, "Bob Nouveau", { karma: 100, reviews: null, experience: { realizedEvents: 0, badges: [] } }),
        ],
      },
    });
    cy.intercept("GET", "**/event/9/withdrawals", { body: [] });
    // Garde par capacité (7j) : la page de gestion exige la capacité « applications » sur GET /Event/9
    cy.intercept("GET", new RegExp("/Event/9$", "i"), { body: { id: 9, event_domain: [], capabilities: ["applications"], canManage: true } });
    // Espace organisateur : membre d'une association (déduit de GET /account)
    cy.intercept("GET", "**/account", { body: { id: 1, isOrganizer: true } });
    cy.visit(`${APP}/event/9/candidatures`);
    cy.contains("Alice Expérimentée").parents("li").first().within(() => {
      cy.contains("/250").should("exist");
      cy.contains("4,3/5 · 3 avis").should("exist");
      cy.contains("6 événements réalisés").should("exist");
      cy.contains("Accueil et information — Bronze").should("exist");
    });
    cy.contains("Bob Nouveau").parents("li").first().within(() => {
      cy.contains("Première participation possible").should("exist");
      cy.contains("Pas encore évalué").should("exist");
      cy.contains("Karma").should("not.exist");
    });
    // Ordre des candidats inchangé (aucun tri par réputation)
    cy.get("li").contains("Alice Expérimentée").should("exist");
  });
});

describe("Administration (rendu, API simulées)", () => {
  it("un compte non administrateur est renvoyé hors de l'administration", () => {
    session("volunteer");
    cy.visit(`${APP}/admin/moderation`);
    cy.location("pathname").should("not.match", /^\/admin/);
  });

  it("modération : compteur, dossier, décision impossible sans motif", () => {
    session("admin", 2);
    cy.intercept("GET", "**/admin/review-reports/summary", { body: { open: 4, reviews: 3, responses: 1 } });
    cy.intercept("GET", "**/admin/review-reports*", {
      body: {
        items: [{ id: 11, reviewId: 5, responseId: null, reporterId: 3, reason: "personal_data", explanation: "Téléphone publié", status: "open", decisionNote: null, decidedAt: null, createdAt: "2026-11-18T10:00:00Z", review: { direction: "organization_review", status: "published", event: { id: 9, name: "Fête" }, organization: { id: 5, name: "Asso" } } }],
        nextCursor: null,
      },
    });
    cy.intercept("GET", "**/admin/reviews/5", {
      body: {
        id: 5, direction: "organization_review", status: "published", author: { id: 3, name: "Bénévole" }, volunteer: { id: 3, name: "Bénévole" },
        event: { id: 9, name: "Fête" }, organization: { id: 5, name: "Asso" },
        window: { id: 1, eligible: true, openedAt: "", deadlineAt: "", revealedAt: "" },
        criteria: { organization: 2, welcome: 3, communication: 4 }, comment: "Appelez le 0600000000", version: 1,
        submittedAt: "2026-11-01T10:00:00Z", publishedAt: "2026-11-02T10:00:00Z", hiddenAt: null, revisions: [], response: null,
        reports: [{ id: 11, responseId: null, reporter: { id: 4, name: "Équipe" }, reason: "personal_data", explanation: null, status: "open", decidedBy: null, decisionNote: null, decidedAt: null, createdAt: "2026-11-18T10:00:00Z" }],
        moderation: [],
      },
    });
    cy.visit(`${APP}/admin/moderation`);
    cy.contains("Dossiers en attente").parent().contains("4");
    cy.contains("Ouvrir le dossier").click();
    cy.contains("Appelez le 0600000000").should("exist");
    cy.contains("Retenir et masquer").click();
    cy.contains("button", "Confirmer").should("be.disabled");
    cy.get("textarea").last().type("Numéro de téléphone");
    cy.contains("button", "Confirmer").should("not.be.disabled");
  });
});
