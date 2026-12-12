import { API } from "../support/e2e-real";

const adminMail = "admin.recette@recette.benevolink.test";
const volunteerMail = "zoe.guerin@recette.benevolink.test";
const presetsPath = "/task-preset/admin/create-TaskPreset";
const unique = () => crypto.randomUUID().slice(0, 8);

interface Account {
  id: number;
  mail: string;
  token: string;
}

interface Club {
  id: number;
  name: string;
  status: string;
  verification: string;
}

interface Session {
  accessToken: string;
  code?: string;
  user?: { emailVerified: boolean };
}

let adminToken: string | undefined;

const seedPassword = () =>
  cy.env<{ SEED_PASSWORD: string }>(["SEED_PASSWORD"], { log: false }).then(({ SEED_PASSWORD }) => {
    expect(SEED_PASSWORD, "mot de passe E2E configuré").to.be.a("string").and.not.equal("");
    return SEED_PASSWORD;
  });

const api = <T>(token: string | undefined, method: string, path: string, body?: object) =>
  cy.request<T>({
    method,
    url: `${API}${path}`,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body,
    failOnStatusCode: false,
    log: false,
  });

const requestLogin = (mail: string, password: string, attempts = 3): Cypress.Chainable<Cypress.Response<Session>> =>
  api<Session>(undefined, "POST", "/auth/login", { mail, password }).then((response) => {
    if (response.status === 429 && attempts > 1) {
      // Respecter la limite commune aux connexions UI et API.
      const seconds = Number(response.headers["retry-after"] ?? 60);
      return cy.wait(seconds * 1000 + 500).then(() => requestLogin(mail, password, attempts - 1));
    }
    return cy.wrap(response, { log: false });
  });

const logIn = (mail: string, password: string) =>
  requestLogin(mail, password).then(({ status, body }) => {
    expect(status, `connexion de ${mail}`).to.eq(201);
    expect(body.accessToken, "jeton d’accès réel").to.be.a("string");
    return cy.wrap(body, { log: false });
  });

const admin = () =>
  cy.then(() => {
    if (adminToken) return cy.wrap(adminToken, { log: false });
    return seedPassword().then((password) => logIn(adminMail, password).then(({ accessToken }) => {
      adminToken = accessToken;
      return cy.wrap(accessToken, { log: false });
    }));
  });

const clearBrowserSession = () => {
  cy.clearAllCookies();
  cy.clearAllLocalStorage();
  cy.clearAllSessionStorage();
};

const openAs = (mail: string, path: string, password?: string) => {
  clearBrowserSession();
  cy.loginUi(mail, password);
  cy.navigateInApp(path);
};

// Le back-office émet le même lien de vérification que l'inscription publique.
// On garde la capacité de la route d'inscription pour les parcours qui la testent.
const verifiedAccount = (label: string): Cypress.Chainable<Account> =>
  admin().then((token) => seedPassword().then((password) => {
    const mail = `r5-${label}-${unique()}@e2e.test`;
    return api<{ id: number }>(token, "POST", "/user", {
      mail, password, role: "volunteer",
      profil: { first_name: "Compte", last_name: "Recette R5" },
    }).then(({ status, body }) => {
      expect(status, "compte dédié créé").to.eq(201);
      clearBrowserSession();
      cy.verifyEmailFromMailpit(mail);
      return logIn(mail, password).then((session) => {
        expect(session.user?.emailVerified, "adresse du compte dédiée confirmée").to.eq(true);
        return { id: body.id, mail, token: session.accessToken };
      });
    });
  }));

const address = { num: "10", street: "Rue de Paris", city: "Montreuil", postal_code: "93100", country: "France" };

const createClub = (owner: Account, label: string) =>
  api<Club>(owner.token, "POST", "/club/create", {
    name: `R5 ${label} ${unique()}`,
    description: "Association dédiée à la recette des comptes et de l’administration.",
    address,
  }).then(({ status, body }) => {
    expect(status, "association dédiée créée").to.eq(201);
    expect(body).to.include({ status: "active", verification: "unverified" });
    return body;
  });

interface Member { userId: number; role: "owner" | "manager" }

const expectMember = (token: string, club: Club, account: Account, role: Member["role"]) =>
  api<Member[]>(token, "GET", `/club/${club.id}/managers`).then(({ status, body }) => {
    expect(status, "liste des membres de l’association").to.eq(200);
    expect(body.find(({ userId }) => userId === account.id)).to.include({ role });
  });

const createReportFor = (target: Account, club: Club, reporterToken: string) => {
  const start = new Date();
  start.setUTCDate(start.getUTCDate() + 30);
  start.setUTCHours(9, 0, 0, 0);
  const atHour = (hours: number) => new Date(start.getTime() + hours * 3_600_000).toISOString();
  return api<{ id: number }>(target.token, "POST", "/event", {
    name: `R5 Suspension ${unique()}`, organization_id: club.id,
    description: "Événement dédié à la vérification des accès après suspension.", address,
    StartDate: atHour(0), EndDate: atHour(4), Domain: [],
  }).then(({ status, body: { id: eventId } }) => {
    expect(status, "événement dédié créé").to.eq(201);
    api(target.token, "POST", `/event/${eventId}/tasks`, {
      name: "Accueil", description: "Accueil des participants.", type: "during", category: "Logistique",
      slots: [{ start: atHour(1), end: atHour(2), capacity: 2 }],
    }).its("status").should("eq", 201);
    api(target.token, "POST", `/event/${eventId}/publish`).its("status").should("be.oneOf", [200, 201]);
    api<{ task: { slots: { id: number }[] }[] }>(target.token, "GET", `/event/${eventId}`).then(({ status, body }) => {
      expect(status, "créneau de l’événement dédié").to.eq(200);
      const slotId = body.task[0].slots[0].id;
      api<{ id: number }>(reporterToken, "POST", `/task-slot/${slotId}/apply`, {}).then(({ status, body }) => {
        expect(status, "candidature de la déclarante").to.eq(201);
        api(target.token, "POST", `/applications/${body.id}/decision`, { decision: "accept" })
          .its("status").should("be.oneOf", [200, 201]);
      });
    });
    return api<{ id: number }>(target.token, "GET", `/event/${eventId}/chat`).then(({ status, body }) => {
      expect(status, "salon de l’événement dédié").to.eq(200);
      return api<{ id: number; route: string }>(reporterToken, "POST", "/chat/reports", {
        roomId: body.id, targetType: "behavior", userId: target.id, reason: "abuse_of_power",
        details: "Signalement fictif de recette.", toAdmin: true,
      }).then(({ status, body: report }) => {
        expect(status, "signalement créé").to.eq(201);
        expect(report.route).to.eq("admin");
        return report.id;
      });
    });
  });
};

describe("Recette R5 — Comptes, associations et administration", () => {
  it("modifie un profil et un mot de passe puis révoque l’ancien accès", () => {
    verifiedAccount("profil").then((account) => {
      openAs(account.mail, "/profile-benevole/ProfileMain?modifier=1");
      const description = "Je souhaite aider à l’accueil des participants.";
      cy.get('textarea[name="description"]').clear().type(description);
      cy.contains("button", /^Enregistrer$/).click();
      cy.contains("dd", description).should("be.visible");

      cy.navigateInApp("/parametres");
      seedPassword().then((password) => {
        let newPassword: string;
        do {
          newPassword = crypto.randomUUID();
        } while (newPassword === password);
        cy.get('input[name="newPassword"]').closest("form").within(() => {
          cy.get('input[name="currentPassword"]').type(password, { log: false, parseSpecialCharSequences: false });
          cy.get('input[name="newPassword"]').type(newPassword, { log: false });
          cy.get('input[name="confirm"]').type(newPassword, { log: false });
          cy.contains("button", "Modifier le mot de passe").click();
        });
        cy.contains("Mot de passe modifié. Vos autres appareils ont été déconnectés.").should("be.visible");
        api(account.token, "GET", "/account").its("status").should("eq", 401);
        requestLogin(account.mail, password).its("status").should("eq", 400);
        openAs(account.mail, "/profile-benevole/ProfileMain", newPassword);
        cy.contains("dd", description).should("be.visible");
      });
    });
  });

  it("accepte une invitation, puis transfère la propriété au gestionnaire qui l’accepte", () => {
    verifiedAccount("proprietaire").then((owner) => verifiedAccount("gestionnaire").then((invitee) =>
      createClub(owner, "Transfert").then((club) => {
        const base = `/club/${club.id}`;
        const invitation = { mail: invitee.mail };
        api(invitee.token, "POST", `${base}/invitations`, invitation).its("status").should("eq", 403);
        api(owner.token, "POST", `${base}/invitations`, invitation).its("status").should("eq", 201);

        openAs(invitee.mail, "/invitations");
        cy.get(`button[aria-label="Accepter l'invitation de ${club.name}"]`).click();
        cy.location("pathname").should("eq", `${base}/gestion`);
        expectMember(owner.token, club, invitee, "manager");
        api(invitee.token, "POST", `${base}/transfer`, { toUserId: owner.id }).its("status").should("eq", 403);

        api(owner.token, "POST", `${base}/transfer`, { toUserId: invitee.id }).its("status").should("eq", 201);
        expectMember(owner.token, club, owner, "owner");
        cy.navigateInApp("/invitations");
        cy.get(`button[aria-label="Accepter le transfert de ${club.name}"]`).click();
        cy.location("pathname").should("eq", `${base}/gestion`);
        expectMember(invitee.token, club, invitee, "owner");
        expectMember(invitee.token, club, owner, "manager");
      }),
    ));
  });

  it("suspend un compte par décision administrative et restaure l’accès après réactivation", () => {
    verifiedAccount("suspension").then((target) => createClub(target, "Suspension").then((club) =>
      verifiedAccount("declarant").then(({ token: reporter }) => seedPassword().then((password) =>
        createReportFor(target, club, reporter).then((reportId) => admin().then((token) => {
          const decision = { decision: "upheld", note: "Décision fictive de recette.", suspend: true };
          const report = `/admin/chat-reports/${reportId}/decision`;
          const suspension = `/admin/accounts/${target.id}/suspension`;
          api(reporter, "POST", report, decision).its("status").should("eq", 403);
          api(token, "POST", report, decision).its("status").should("eq", 200);
          api(token, "GET", suspension).its("body").should("include", { suspended: true });

          api(target.token, "GET", "/account").its("status").should("eq", 401);
          requestLogin(target.mail, password).then(({ status, body }) => {
            expect(status, "connexion d’un compte suspendu").to.eq(403);
            expect(body.code).to.eq("ACCOUNT_SUSPENDED");
          });

          const lift = { reason: "Levée de suspension de recette." };
          api(reporter, "POST", `${suspension}/lift`, lift).its("status").should("eq", 403);
          api(token, "POST", `${suspension}/lift`, lift).then(({ status, body }) => {
            expect(status).to.eq(200);
            expect(body).to.include({ suspended: false });
          });
          api(target.token, "GET", "/account").its("status").should("eq", 401);
          return logIn(target.mail, password).then(({ accessToken }) =>
            api(accessToken, "GET", "/account").its("status").should("eq", 200),
          );
        })),
      )),
    ));
  });

  it("réserve la vérification au back-office et affiche le badge sur la fiche publique", () => {
    verifiedAccount("verification").then((owner) => createClub(owner, "Vérification").then((club) => {
      const path = `/club/${club.id}`;
      api(owner.token, "PATCH", `${path}/verification`, { verified: true }).its("status").should("eq", 403);
      api<Club>(undefined, "GET", path).its("body").should("include", { verification: "unverified" });

      openAs(adminMail, "/admin/associations");
      cy.get('button[aria-label]').filter((_, button) => button.getAttribute("aria-label") === `Vérifier ${club.name}`).click();
      cy.contains(`« ${club.name} » est vérifiée.`).should("be.visible");

      clearBrowserSession();
      cy.visit(path);
      cy.contains("h1", club.name).should("be.visible");
      cy.contains("Vérifiée par Bénévolink").should("be.visible");
    }));
  });

  it("protège une association active avant suppression du compte et masque l’association archivée", () => {
    verifiedAccount("suppression").then((owner) => createClub(owner, "Archivage").then((club) =>
      seedPassword().then((password) => {
        const deletion = { currentPassword: password, confirmation: "SUPPRIMER" };
        const path = `/club/${club.id}`;
        api<{ code: string }>(owner.token, "DELETE", "/account/deletion", deletion).then(({ status, body }) => {
          expect(status, "suppression bloquée pour une association active possédée").to.eq(409);
          expect(body.code).to.eq("OWNED_ORGANIZATIONS");
        });
        api<Club>(undefined, "GET", path).its("body").should("include", { status: "active" });
        api(owner.token, "POST", `${path}/archive`).its("status").should("eq", 200);
        api<Club>(owner.token, "GET", path).its("body").should("include", { status: "archived" });
        api(undefined, "GET", path).its("status").should("eq", 404);
        api(owner.token, "DELETE", "/account/deletion", deletion).then(({ status, body }) => {
          expect(status, "compte dédié supprimé").to.eq(200);
          expect(body).to.include({ deleted: true });
        });
        api(owner.token, "GET", "/account").its("status").should("eq", 401);
        requestLogin(owner.mail, password).its("status").should("eq", 400);
      }),
    ));
  });

  it("publie un modèle de tâche depuis le back-office et refuse sa création à un bénévole", () => {
    seedPassword().then((password) => logIn(volunteerMail, password).then(({ accessToken }) => {
      const name = `R5 Accueil ${unique()}`;
      const description = "Accueillir les participants et les orienter.";
      api(accessToken, "POST", presetsPath, {
        name, description, type: "during", status: "in_progress", number_of_volunteer: 2, skills: [],
      }).its("status").should("eq", 403);

      openAs(adminMail, "/admin/modeles");
      cy.contains("button", "Nouveau modèle").click();
      cy.get('[role="dialog"]').within(() => {
        cy.contains("label", /^Nom$/).find("input").type(name);
        cy.contains("label", "Description proposée").find("textarea").type(description);
        cy.contains("label", "Bénévoles").find("input").clear().type("2");
        cy.contains("button", "Enregistrer").click();
      });
      cy.contains("li", name).should("contain.text", description);
      api<{ name: string; number_of_volunteer: number }[]>(accessToken, "GET", "/task-preset/task-preset")
        .then(({ status, body }) => {
          expect(status, "modèles accessibles à la création d’une mission").to.eq(200);
          expect(body.find((preset) => preset.name === name)).to.include({ number_of_volunteer: 2 });
        });
    }));
  });
});
