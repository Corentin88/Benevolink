/// <reference types="cypress" />
// Commandes de la recette de bout en bout (backend réel sur `benevolink_e2e`, e-mails dans Mailpit).
// Chaque test crée ses propres comptes (adresses uniques @e2e.test) : aucune dépendance entre tests,
// aucun compte administrateur réel utilisé ni modifié.

/** Adresses configurables (cypress.e2e-real.config.ts : E2E_API_URL, E2E_MAILPIT_URL). */
export const API = String(Cypress.expose("API_URL"));
export const MAILPIT = String(Cypress.expose("MAILPIT_URL"));

/**
 * Mot de passe des comptes de test (comptes de recette ET comptes @e2e.test créés par les tests) :
 * lu dans CYPRESS_SEED_PASSWORD, jamais écrit dans le dépôt ni affiché dans le journal Cypress.
 */
const seedPassword = (): Cypress.Chainable<string> =>
  cy.env<{ SEED_PASSWORD?: string }>(["SEED_PASSWORD"], { log: false }).then(({ SEED_PASSWORD }) => {
    if (typeof SEED_PASSWORD !== "string" || SEED_PASSWORD.length < 8) {
      throw new Error("Variable CYPRESS_SEED_PASSWORD absente ou trop courte : la définir avant de lancer la recette E2E.");
    }
    return SEED_PASSWORD;
  });

/**
 * Image de test : fixture PNG 64 × 64 réelle (cypress/fixtures/e2e-image.png), chargée sous l'alias
 * `@png` par `cy.fixture("e2e-image.png", null).as("png")` dans le beforeEach du test.
 */
export const pngFile = (fileName: string) => ({ contents: "@png", fileName, mimeType: "image/png" });

export interface E2eUser {
  mail: string;
  firstName: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Cypress {
    interface Chainable {
      /** Inscription par l'API publique (même route que le formulaire), adresse unique. */
      signupApi(prefix: string): Chainable<E2eUser>;
      /** Ouvre le lien de vérification reçu dans Mailpit (parcours réel de l'utilisateur). */
      verifyEmailFromMailpit(mail: string): Chainable<void>;
      /** Connexion par le formulaire (mot de passe par défaut : CYPRESS_SEED_PASSWORD). */
      loginUi(mail: string, password?: string): Chainable<void>;
      /** Compte vérifié et connecté, prêt pour un parcours. */
      verifiedSession(prefix: string): Chainable<E2eUser>;
      /**
       * Analyse axe-core (WCAG 2.x A/AA) de la page courante : échoue sur les violations
       * « serious » ou « critical », journalise les autres. Ne remplace pas la vérification manuelle.
       */
      checkA11y(context?: string): Chainable<void>;
      /** Aucun conteneur de défilement concurrent du document (double barre verticale). */
      assertSingleScroll(): Chainable<void>;
      /**
       * Navigation interne (React Router), SANS rechargement : un `cy.visit` relance
       * /auth/refresh-token, limité à 30 par minute et par adresse IP.
       */
      navigateInApp(path: string): Chainable<void>;
    }
  }
}

const unique = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;

Cypress.Commands.add("signupApi", (prefix: string) => {
  const mail = `${prefix}-${unique()}@e2e.test`;
  const firstName = `E2E${prefix.slice(0, 8)}`;
  return seedPassword().then((password) =>
    cy
      .request({
        method: "POST",
        url: `${API}/auth/signup`,
        log: false,
        body: {
          mail,
          password,
          profil: { first_name: firstName, last_name: "Recette", address: { city: "Nancy", postal_code: "54000", country: "France" } },
        },
      })
      .its("status")
      .should("eq", 201)
      .then(() => ({ mail, firstName })),
  );
});

Cypress.Commands.add("verifyEmailFromMailpit", (mail: string) => {
  // Le message est envoyé sans attendre la réponse de l'inscription : interrogation bornée
  const find = (attempt: number): Cypress.Chainable<string> =>
    cy.request(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${mail}"`)}`).then((res) => {
      const id = res.body.messages?.[0]?.ID as string | undefined;
      if (id) return cy.wrap(id);
      if (attempt >= 20) throw new Error(`Aucun e-mail reçu dans Mailpit pour ${mail}`);
      return cy.wait(500).then(() => find(attempt + 1));
    });
  find(0).then((id) =>
    cy.request(`${MAILPIT}/api/v1/message/${id}`).then((res) => {
      const text = `${res.body.Text ?? ""} ${res.body.HTML ?? ""}`;
      const link = text.match(/https?:\/\/[^\s"'<>]*\/verifier-email\?token=[^\s"'<>&]+/)?.[0];
      expect(link, "lien de vérification").to.be.a("string");
      const url = new URL(link as string);
      cy.visit(`${url.pathname}${url.search}`);
      cy.contains(/adresse (e-mail )?(est )?confirmée|adresse vérifiée|confirmée/i).should("be.visible");
    }),
  );
});

let loginCount = 0;

Cypress.Commands.add("loginUi", (mail: string, password?: string) => {
  // L'API limite les connexions (5/min/IP) : sur 429, nouvelle tentative après le délai indiqué par
  // l'en-tête Retry-After (consigne du serveur, pas une attente arbitraire), trois fois au plus
  // (les specs à plusieurs personnages enchaînent les connexions). Alias propre à chaque appel : avec
  // un alias commun, plusieurs connexions dans un même test pouvaient relire une réponse antérieure.
  // Réponse finale exposée sous l'alias `@loginResponse` (jeton d'accès pour les contrôles d'API).
  const alias = `login${++loginCount}`;
  let last: { statusCode: number; headers: Record<string, string | string[]>; body: unknown } | undefined;
  cy.intercept("POST", "**/auth/login").as(alias);
  cy.visit("/login");
  cy.get("#mail").type(mail);
  (password ? cy.wrap(password, { log: false }) : seedPassword()).then((value) => {
    cy.get("#password").type(value, { log: false });
  });
  const attempt = (left: number) => {
    cy.get('button[type="submit"]').click();
    cy.wait(`@${alias}`).then(({ response }) => {
      last = response;
      if (response?.statusCode !== 429) return;
      expect(left, "connexion toujours limitée (429) après plusieurs attentes Retry-After").to.be.greaterThan(1);
      const seconds = Number(response.headers["retry-after"] ?? 60);
      cy.wait(Math.min(seconds, 65) * 1000 + 500);
      attempt(left - 1);
    });
  };
  attempt(3);
  cy.then(() => {
    expect(last?.statusCode, "réponse de connexion").to.be.oneOf([200, 201]);
    cy.wrap(last, { log: false }).as("loginResponse");
  });
  cy.location("pathname").should("not.eq", "/login");
});

interface AxeResult {
  violations: { id: string; impact: string | null; help: string; nodes: { target: string[] }[] }[];
}

Cypress.Commands.add("checkA11y", (context = "page") => {
  // Contrastes mesurés après les animations d'entrée (opacité en cours = faux échec)
  cy.document({ log: false }).should((doc) => {
    const running = doc.getAnimations().filter((anim) => anim.playState === "running" && anim.effect?.getTiming().iterations !== Infinity);
    expect(running.length, "animations terminées").to.eq(0);
  });
  cy.readFile("node_modules/axe-core/axe.min.js", { log: false }).then((source: string) => {
    cy.window({ log: false }).then((win) => {
      const w = win as unknown as { axe?: { run: (ctx: Document, opts: object) => Promise<AxeResult> }; eval: (s: string) => void };
      if (!w.axe) w.eval(source);
      return cy
        .wrap(w.axe!.run(win.document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } }), { log: false, timeout: 30000 })
        .then((value) => {
          const result = value as AxeResult;
          const lines = result.violations.map((v) => `[${v.impact}] ${v.id} — ${v.help} — ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`);
          lines.forEach((l) => Cypress.log({ name: "axe", message: `${context} ${l}` }));
          const blocking = result.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
          expect(blocking.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`), `axe ${context}`).to.deep.equal([]);
        });
    });
  });
});

Cypress.Commands.add("assertSingleScroll", () => {
  cy.window({ log: false }).then((win) => {
    const doc = win.document;
    // Conteneurs défilants de grande taille autres que le document = seconde barre principale
    const competing = [...doc.querySelectorAll<HTMLElement>("body *")].filter((el) => {
      const style = win.getComputedStyle(el);
      if (!/(auto|scroll)/.test(style.overflowY)) return false;
      if (el.closest("[role=dialog], [data-cy=account-menu], .maplibregl-map")) return false;
      return el.scrollHeight > el.clientHeight + 1 && el.clientHeight > win.innerHeight * 0.6;
    });
    expect(competing.map((el) => `${el.tagName.toLowerCase()}#${el.id}.${el.className.toString().slice(0, 60)}`), "conteneurs défilants concurrents").to.deep.equal([]);
    expect(doc.documentElement.scrollWidth, "aucun défilement horizontal").to.be.at.most(win.innerWidth + 1);
  });
});

Cypress.Commands.add("navigateInApp", (path: string) => {
  cy.window({ log: false }).then((win) => {
    win.history.pushState({}, "", path);
    win.dispatchEvent(new win.PopStateEvent("popstate"));
  });
  cy.location("pathname").should("eq", path.split("?")[0]);
});

Cypress.Commands.add("verifiedSession", (prefix: string) =>
  cy.signupApi(prefix).then((user) => {
    cy.verifyEmailFromMailpit(user.mail);
    cy.loginUi(user.mail);
    return cy.wrap(user);
  }),
);
