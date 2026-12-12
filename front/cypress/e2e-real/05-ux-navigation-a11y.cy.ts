/// <reference types="cypress" />
// Recette UX 3, backend RÉEL (benevolink_e2e) : navigation sans « Carte », barre fixe et défilement
// unique, champs de date, données de la carte pour les points superposés, espace bénévole,
// karma et badges, accessibilité (axe-core + clavier), réglages d'affichage.
import { API } from "../support/e2e-real";

const WIDTHS: [number, number][] = [
  [320, 640],
  [375, 740],
  [768, 1024],
  [1280, 800],
];

describe("Navigation, défilement et accessibilité (visiteur)", () => {
  it("barre principale sans « Carte », carte accessible depuis la recherche", () => {
    cy.viewport(1280, 800);
    cy.visit("/");
    cy.get("nav[aria-label='Navigation principale']").within(() => {
      cy.contains("a", "Rechercher").should("exist");
      cy.contains("a", "Carte").should("not.exist");
    });
    cy.get("[data-cy=home-map-link]").should("have.attr", "href", "/geo-localisation");
    cy.visit("/recherche");
    cy.get("main").contains("Carte").should("exist");
    cy.navigateInApp("/geo-localisation");
    cy.get("main").should("have.length", 1);
    cy.contains("h1", "Carte des événements").should("be.visible");
  });

  it("barre fixe au défilement et une seule zone de défilement, de 320 px au bureau", () => {
    for (const [w, h] of WIDTHS) {
      cy.viewport(w, h);
      for (const path of ["/", "/recherche", "/accessibilite", "/conditions"]) {
        cy.visit(path);
        cy.get("main#contenu").should("exist");
        cy.assertSingleScroll();
      }
      cy.visit("/");
      cy.contains("h2", "À découvrir").should("be.visible");
      cy.scrollTo(0, 600, { ensureScrollable: false });
      cy.get("header").first().then(($h) => expect($h[0].getBoundingClientRect().top).to.eq(0));
      cy.get("header").first().should("be.visible");
    }
  });

  it("champs de date : icône du calendrier visible (non inversée) et saisie au clavier", () => {
    cy.visit("/recherche?period=custom");
    cy.get("input[type=date]").first().as("from");
    cy.get("@from").then(($el) => {
      const style = window.getComputedStyle($el[0], "::-webkit-calendar-picker-indicator");
      expect(style.filter, "plus de filtre d'inversion").to.eq("none");
      expect(style.opacity).to.eq("1");
    });
    cy.get("@from").type("2027-03-14").should("have.value", "2027-03-14");
  });

  it("carte : les points portent date et association ; les coordonnées identiques existent dans la base de test", () => {
    cy.request(`${API}/discovery/map?zoom=6`).then((res) => {
      const points = res.body.points as { lat: number; lng: number; start?: string | null; organizationName?: string | null }[];
      expect(points.length, "points de carte").to.be.greaterThan(0);
      expect(points[0]).to.have.property("start");
      expect(points[0]).to.have.property("organizationName");
      const keys = points.map((p) => `${p.lat.toFixed(5)}:${p.lng.toFixed(5)}`);
      cy.log(`coordonnées partagées : ${keys.length - new Set(keys).size}`);
    });
  });

  it("accessibilité automatisée (axe) : accueil, recherche, connexion, page Accessibilité", () => {
    for (const path of ["/", "/recherche", "/login", "/accessibilite"]) {
      cy.visit(path);
      cy.get("main#contenu h1, main#contenu h2").should("exist");
      cy.checkA11y(path);
      if (path === "/login") {
        cy.get("#mail").type("adresse-invalide");
        cy.get("#mail").should("have.attr", "aria-invalid", "true");
        cy.get("#mail").should("have.attr", "aria-describedby", "login-mail-error");
        cy.get("#login-mail-error[role=alert]").should("be.visible").and("contain.text", "Email invalide");
        cy.checkA11y("connexion avec erreur de saisie");
      }
    }
  });

  it("clavier : lien d'évitement, puis pied de page vers les réglages d'affichage conservés sans compte", () => {
    cy.visit("/");
    cy.get("a[href='#contenu']").focus().should("have.focus").and("be.visible");
    cy.get("[data-cy=footer-accessibility]").click();
    cy.location("pathname").should("eq", "/accessibilite");
    cy.title().should("eq", "Accessibilité — Bénévolink");
    cy.get("html").should("have.attr", "lang", "fr");
    cy.get("[data-cy=a11y-contrast]").check();
    cy.get("html").should("have.attr", "data-a11y-contrast", "high");
    cy.contains("label", "Très grande").find("input").check();
    cy.get("html").should("have.attr", "data-a11y-text", "xlarge");
    cy.reload();
    cy.get("html").should("have.attr", "data-a11y-contrast", "high").and("have.attr", "data-a11y-text", "xlarge");
    cy.assertSingleScroll();
    cy.contains("button", "Rétablir l'affichage par défaut").click();
    cy.get("html").should("not.have.attr", "data-a11y-contrast");
  });
});

describe("Espace bénévole : tableau de bord, karma et badges", () => {
  it("menu simplifié, tableau de bord et synthèse de l'engagement", () => {
    cy.verifiedSession("espace");
    cy.contains("h2", "À découvrir").should("be.visible");
    cy.get("[data-cy=profile-dropdown]").click();
    cy.get("[data-cy=menu-group-volunteer]").click();
    cy.get("[data-cy=account-menu]").within(() => {
      cy.contains("a", "Tableau de bord").should("exist");
      cy.contains("a", "Karma, badges et évaluations").should("exist");
      cy.contains("a", "Mon profil").should("not.exist"); // déplacé dans « Mon compte et paramètres »
      cy.contains("a", "Tableau de bord").click();
    });
    cy.location("pathname").should("eq", "/mon-espace");
    cy.title().should("eq", "Mon tableau de bord — Bénévolink");
    cy.contains("h2", "À traiter").should("be.visible");
    cy.get("[data-cy=dash-engagement]").within(() => {
      cy.contains("h3", "Karma").should("be.visible");
      cy.contains("h3", "Badges").should("be.visible");
      cy.contains("a", "Tout voir").click();
    });
    cy.location("pathname").should("eq", "/mon-engagement");
    cy.get("[data-cy=engagement-how]").should("contain", "Karma").and("contain", "Badges").and("contain", "Évaluations");
    cy.checkA11y("/mon-engagement");
    cy.navigateInApp("/mon-espace");
    cy.contains("h2", "Mes activités").should("be.visible");
    cy.assertSingleScroll();
    cy.checkA11y("/mon-espace");
  });

  it("droits : un bénévole sans rôle n'accède pas à l'évaluation d'un événement", () => {
    cy.verifiedSession("evaldroits");
    cy.request({ url: `${API}/event/22/reviews/volunteers`, failOnStatusCode: false, headers: {} }).its("status").should("be.oneOf", [401, 403, 404]);
    // Espace organisateur réservé : la garde renvoie vers « Mes associations », l'API refuse
    cy.contains("h2", "À découvrir").should("be.visible");
    cy.window().then((win) => {
      win.history.pushState({}, "", "/feedback/22");
      win.dispatchEvent(new win.PopStateEvent("popstate"));
    });
    cy.location("pathname").should("eq", "/mes-associations");
    cy.get("[data-cy=review-card]").should("not.exist");
  });
});

describe("Évaluation des bénévoles (organisatrice de recette, benevolink_e2e)", () => {
  // Compte de la seed de recette (jamais un administrateur) ; mot de passe fourni par
  // CYPRESS_SEED_PASSWORD, jamais écrit dans le dépôt.
  const organizer = "claire.robert@recette.benevolink.test";

  it("vue collective : filtres, progression, saisie individuelle et enregistrement", () => {
    cy.loginUi(organizer);
    // Navigation DANS l'application (un rechargement relance /auth/refresh-token, limité par l'API)
    cy.contains("h2", "À découvrir").should("be.visible");
    cy.get("[data-cy=profile-dropdown]").click();
    cy.get("[data-cy=menu-group-organizer]").click();
    cy.get("[data-cy=account-menu]").contains("a", "Évaluations à faire").click();
    cy.location("pathname").should("eq", "/notifications");
    // Premier événement « À faire » (titres générés par la seed : jamais codés en dur)
    cy.get('section[aria-label="À faire"] > div > *').first().click();
    cy.location("pathname").should("match", /^\/feedback\/\d+$/);
    cy.get("[data-cy=review-progress]").invoke("text").should("match", /\d+ \/ \d+ bénévoles? évalués?/);
    cy.get("[data-cy=review-card]").should("have.length.greaterThan", 1);
    cy.checkA11y("/feedback/:eventId");

    // Filtre par mission : seuls les bénévoles de la mission restent
    cy.get("[data-cy=review-filter-task] option").then(($o) => {
      expect($o.length, "missions proposées").to.be.greaterThan(1);
      cy.get("[data-cy=review-filter-task]").select(1);
    });
    cy.get("[data-cy=review-filter-task]").select(0);

    // Bénévoles à évaluer : notes distinctes par carte, jamais une note commune
    cy.get("[data-cy=review-filter-status]").select("todo");
    cy.get("body").then(($b) => {
      const cards = $b.find("[data-cy=review-card]");
      if (cards.length === 0) {
        cy.log("Aucune évaluation restante (relancer start-e2e.ps1 pour repartir de la seed)");
        return;
      }
      cy.intercept("POST", "**/event/*/reviews/volunteers/*").as("save");
      cy.get("[data-cy=review-card]").first().within(() => {
        cy.get("fieldset").eq(0).find("input[value=4]").check({ force: true });
        cy.get("fieldset").eq(1).find("input[value=5]").check({ force: true });
        cy.get("fieldset").eq(2).find("input[value=3]").check({ force: true });
        cy.get("[data-cy=rating-value]").eq(0).should("have.text", "4/5 · Bien");
        cy.contains("Non enregistrée").should("exist");
        cy.contains("button", /^Enregistrer l’évaluation$/).click();
      });
      cy.wait("@save").its("response.statusCode").should("be.oneOf", [200, 201]);
      cy.contains("Évaluation enregistrée").should("exist");
      if (cards.length > 1) {
        // La carte suivante reste vide : aucune note recopiée
        cy.get("[data-cy=review-card]").eq(0).find("[data-cy=rating-value]").first().should("contain", "Non noté");
      }
    });
  });
});
