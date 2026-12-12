/// <reference types="cypress" />
// Finitions UX, backend RÉEL (benevolink_e2e) : identité et accès direct au profil depuis
// /mon-espace, avatar du bouton « Mon compte », menu compte réorganisé et déconnexion,
// évaluation collective (mission, créneau, événement, exclusion, absence de doublon, refus).
// Les connexions suivies de navigations internes évitent la limite /auth/refresh-token (30/min).

const RECETTE = (name: string) => `${name}@recette.benevolink.test`;

describe("Profil, avatar et menu « Mon compte »", () => {
  it("tableau de bord : identité, modification directe du profil, avatar et menu", () => {
    cy.viewport(1280, 800);
    cy.verifiedSession("finitions").then((user) => {
      // Avatar du bouton : initiales du profil (aucune photo), taille fixe
      cy.get("[data-cy=profile-dropdown]").should("have.attr", "aria-label", "Mon compte");
      cy.get("[data-cy=profile-dropdown] > span").first().should("have.text", `${user.firstName.charAt(0)}R`.toUpperCase());
      cy.get("[data-cy=profile-dropdown] > span").first().then(($a) => {
        const r = $a[0].getBoundingClientRect();
        expect(Math.round(r.width)).to.eq(28);
        expect(Math.round(r.height)).to.eq(28);
      });

      // /mon-espace : zone d'identité et bouton « Modifier mon profil »
      cy.contains("header a", "Mon espace").click();
      cy.location("pathname").should("eq", "/mon-espace");
      cy.get("[data-cy=dash-identity]").should("contain", user.firstName).and("contain", "Recette");
      cy.get("[data-cy=dash-edit-profile]").click();
      cy.location("pathname").should("eq", "/profile-benevole/ProfileMain");
      cy.location("search").should("eq", "?modifier=1");
      cy.contains("button", "Enregistrer").should("be.visible"); // formulaire ouvert d'emblée
      cy.contains("button", "Annuler").click();
      cy.location("search").should("eq", "");

      // Menu : rubriques + trois liens directs ; fermeture Échap, clic extérieur, navigation
      cy.get("[data-cy=profile-dropdown]").click();
      cy.get("[data-cy=account-links] a").then(($links) => {
        expect([...$links].map((a) => a.textContent?.trim())).to.deep.equal(["Mon profil", "Paramètres", "Invitations"]);
      });
      cy.get("[data-cy=account-menu]").should("not.contain", "Modération et signalements").and("not.contain", "Mes notifications");
      cy.get("body").type("{esc}");
      cy.get("[data-cy=account-menu]").should("not.exist");
      cy.get("[data-cy=profile-dropdown]").click();
      cy.get("h1").first().click({ force: true });
      cy.get("[data-cy=account-menu]").should("not.exist");
      cy.get("[data-cy=profile-dropdown]").click();
      cy.get("[data-cy=account-links]").contains("a", "Paramètres").click();
      cy.location("pathname").should("eq", "/parametres");
      cy.get("[data-cy=account-menu]").should("not.exist");
      // Modération toujours accessible depuis les paramètres
      cy.get("[data-cy=settings-moderation]").should("have.attr", "href", "/moderation");

      // Déconnexion toujours visible en pied de menu
      cy.intercept("POST", "**/auth/logout").as("logout");
      cy.get("[data-cy=profile-dropdown]").click();
      cy.get("[data-cy=logout-button]").click();
      cy.wait("@logout").its("response.statusCode").should("be.oneOf", [200, 201, 204]);
      cy.location("pathname").should("eq", "/");
    });
  });
});

describe("Évaluation collective (comptes de recette, benevolink_e2e)", () => {
  /**
   * Ouvre un événement de la liste « Évaluations à faire » : par son titre quand la seed le fixe
   * (`seed-event-plan.ts`), sinon le premier de la section indiquée (titres générés).
   */
  const openEvaluations = (mail: string, target: { title: string } | { section: string }) => {
    cy.loginUi(mail); // mot de passe : CYPRESS_SEED_PASSWORD
    cy.contains("h2", "À découvrir").should("be.visible");
    cy.get("[data-cy=profile-dropdown]").click();
    cy.get("[data-cy=menu-group-organizer]").click();
    cy.get("[data-cy=account-menu]").contains("a", "Évaluations à faire").click();
    if ("title" in target) cy.contains(target.title).click();
    else cy.get(`section[aria-label="${target.section}"] > div > *`).first().click();
    cy.get("[data-cy=review-mode]").contains("button", "Évaluation collective").click();
    cy.get("[data-cy=collective-panel]").should("be.visible");
  };

  it("mission, créneau, événement : sélection, exclusion, récapitulatif, enregistrement distinct, sans doublon", () => {
    openEvaluations(RECETTE("camille.martin"), { title: "Grande collecte d’automne" });
    cy.checkA11y("évaluation collective");

    // Événement complet : chaque bénévole une seule fois (missions multiples comprises)
    cy.get("[data-cy=collective-volunteer]").then(($rows) => {
      const names = [...$rows].map((r) => r.querySelector("span span")?.textContent);
      expect(new Set(names).size, "aucun doublon").to.eq(names.length);
      expect(names.length, "bénévoles à évaluer").to.be.at.least(2);
    });

    // Par mission puis par créneau : le groupe se restreint, le libellé suit
    cy.get("[data-cy=review-filter-task]").select(1);
    cy.get("#collective-title").should("contain", "mission");
    cy.get("#review-slot").then(($slot) => {
      if ($slot.find("option").length > 1) {
        cy.get("#review-slot").select(1);
        cy.get("#collective-title").should("contain", "créneau");
      }
    });
    cy.get("[data-cy=review-filter-task]").select(0);
    cy.get("#collective-title").should("contain", "tout l'événement");

    // Tout désélectionner / tout sélectionner, puis exclusion manuelle du premier
    cy.contains("button", "Tout désélectionner").click();
    cy.get("[data-cy=collective-selected]").should("contain", "0 sélectionné");
    cy.get("[data-cy=collective-apply]").should("be.disabled");
    cy.contains("button", "Tout sélectionner").click();
    cy.get("[data-cy=collective-volunteer] input").first().uncheck();
    let excluded = "";
    cy.get("[data-cy=collective-volunteer]").first().find("span span").first().invoke("text").then((t) => {
      excluded = t;
    });

    // Notes communes, récapitulatif, retour sans enregistrement
    cy.get("[data-cy=collective-panel] fieldset").eq(1).find("input[value=4]").check({ force: true });
    cy.get("[data-cy=collective-panel] fieldset").eq(2).find("input[value=4]").check({ force: true });
    cy.get("[data-cy=collective-apply]").should("be.disabled"); // trois notes requises
    cy.get("[data-cy=collective-panel] fieldset").eq(3).find("input[value=5]").check({ force: true });
    cy.get("[data-cy=collective-panel] textarea").type("Merci pour votre aide !");
    cy.get("[data-cy=collective-apply]").should("not.be.disabled").click();
    cy.get("[data-cy=collective-recap]").should(($r) => expect($r.text()).to.contain(excluded));
    cy.get("[data-cy=collective-recap]").should("contain", "4/5 · Bien").and("contain", "5/5 · Excellent").and("contain", "Merci pour votre aide !");

    // Confirmation : une évaluation distincte par bénévole (POST individuels)
    cy.intercept("POST", "**/reviews/volunteers/*").as("save");
    cy.get("[data-cy=collective-count]").invoke("text").then((text) => {
      const n = Number(text.match(/\d+/)?.[0]);
      expect(n).to.be.greaterThan(0);
      cy.get("[data-cy=collective-confirm]").click();
      for (let i = 0; i < n; i++) cy.wait("@save").its("response.statusCode").should("be.oneOf", [200, 201]);
      cy.get("[data-cy=collective-done]").should("contain", `${n} évaluation`);
    });

    // Reprise : les bénévoles évalués ne sont plus proposés, l'exclu l'est toujours
    cy.contains("button", "Évaluer un autre groupe").click();
    cy.get("[data-cy=collective-panel]").should(($p) => expect($p.text()).to.contain(excluded));
    cy.get("[data-cy=collective-panel]").should("contain", "déjà évalué");
  });

  it("refus : aucun bénévole proposé quand tous sont déjà évalués", () => {
    // État produit par le test lui-même (jamais supposé dans la seed) : les bénévoles restants
    // de l'événement sont d'abord évalués collectivement, puis le groupe doit être vide.
    openEvaluations(RECETTE("camille.martin"), { title: "Grande collecte d’automne" });
    cy.intercept("POST", "**/reviews/volunteers/*").as("save");
    cy.get("[data-cy=collective-panel]").then(($panel) => {
      if ($panel.find("[data-cy=collective-volunteer]").length === 0) return;
      cy.contains("button", "Tout sélectionner").click();
      for (const i of [1, 2, 3]) cy.get("[data-cy=collective-panel] fieldset").eq(i).find("input[value=4]").check({ force: true });
      cy.get("[data-cy=collective-apply]").should("not.be.disabled").click();
      cy.get("[data-cy=collective-count]").invoke("text").then((text) => {
        const n = Number(text.match(/\d+/)?.[0]);
        cy.get("[data-cy=collective-confirm]").click();
        for (let i = 0; i < n; i++) cy.wait("@save").its("response.statusCode").should("be.oneOf", [200, 201]);
        cy.get("[data-cy=collective-done]").should("contain", `${n} évaluation`);
      });
      cy.contains("button", "Évaluer un autre groupe").click();
    });
    cy.get("[data-cy=collective-panel]").should("contain", "Aucun bénévole à évaluer dans ce groupe").and("contain", "déjà évalué");
    cy.get("[data-cy=collective-apply]").should("be.disabled");
  });
});
