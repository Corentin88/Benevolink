import { API, MAILPIT } from "../support/e2e-real";

const adminMail = "admin.recette@recette.benevolink.test";
const organizerMail = "nicolas.thomas@recette.benevolink.test";
const volunteerMail = "lucas.david@recette.benevolink.test";
const address = { num: "10", street: "Rue de Paris", city: "Montreuil", postal_code: "93100", country: "France" };
const passwords = () =>
  cy.env<{ SEED_PASSWORD: string }>(["SEED_PASSWORD"], { log: false }).its("SEED_PASSWORD", { log: false });
const unique = () => crypto.randomUUID().slice(0, 8);

interface LoginResponse { statusCode: number; body: { accessToken: string; user: { emailVerified: boolean } } }
interface Club { id: number; name: string }
interface EventFixture { id: number; name: string; term: string; slotId: number; slotStart: string }

const api = <T>(token: string, method: string, path: string, body?: object) =>
  cy.request<T>({
    method, url: `${API}${path}`, body,
    headers: { Authorization: `Bearer ${token}` }, log: false,
  });

const clearBrowserSession = () => {
  cy.clearAllCookies();
  cy.clearAllLocalStorage();
  cy.clearAllSessionStorage();
};

const signIn = (mail: string, password?: string) => {
  clearBrowserSession();
  cy.loginUi(mail, password);
  return cy.get<LoginResponse>("@loginResponse", { log: false });
};

let organizer: { token: string; club: Club } | undefined;
const organizerSession = () => cy.then(() => {
  if (organizer) return cy.wrap(organizer, { log: false });
  return signIn(organizerMail).then(({ body: { accessToken: token } }) =>
    api<{ organizations: Club[] }>(token, "GET", "/event/managed").then(({ body }) => {
      const club = body.organizations.find(({ name }) => name === "Festival des Arts de Rue de Montreuil");
      assert.exists(club, "association de recette gérée par Nicolas");
      organizer = { token, club: club! };
      return cy.wrap(organizer, { log: false });
    }),
  );
});

// Préconditions réelles, avec identifiants propres à chaque scénario et heures UTC explicites.
const publishedEvent = (token: string, club: Club, label: string): Cypress.Chainable<EventFixture> => {
  const term = unique();
  const name = `R6 ${label} ${term}`;
  const start = new Date();
  start.setUTCDate(start.getUTCDate() + 30);
  start.setUTCHours(9, 0, 0, 0);
  const atHour = (hours: number) => new Date(start.getTime() + hours * 3_600_000).toISOString();
  const slotStart = atHour(1);
  return api<{ id: number }>(token, "POST", "/event", {
    name, organization_id: club.id, description: "Événement dédié à la recette de découverte.",
    address, StartDate: atHour(0), EndDate: atHour(4), Domain: [],
  }).then(({ status, body: { id } }) => {
    expect(status, "création du brouillon").to.eq(201);
    api(token, "POST", `/event/${id}/tasks`, {
      name: "Accueil", description: "Accueil des participants.", type: "during", category: "Logistique",
      slots: [{ start: slotStart, end: atHour(2), capacity: 2 }],
    }).its("status").should("eq", 201);
    api(token, "POST", `/event/${id}/publish`).its("status").should("be.oneOf", [200, 201]);
    return api<{ task: { name: string; slots: { id: number; start: string }[] }[] }>(token, "GET", `/event/${id}`)
      .then(({ body: { task } }) => {
        const slot = task.find(({ name }) => name === "Accueil")?.slots.find(({ start }) => start === slotStart);
        assert.exists(slot, "créneau de la mission dédiée");
        return { id, name, term, slotId: slot!.id, slotStart };
      });
  });
};

const discoveryEvent = (label: string) =>
  organizerSession().then(({ token, club }) => publishedEvent(token, club, label));

// La route d'inscription publique garde sa capacité pour les parcours qui la testent.
const verifiedVolunteer = (label: string) =>
  signIn(adminMail).then(({ body: { accessToken } }) => passwords().then((password) => {
    const mail = `r6-${label}-${unique()}@e2e.test`;
    api(accessToken, "POST", "/user", {
      mail, password, role: "volunteer", profil: { first_name: "Compte", last_name: "Recette R6" },
    }).its("status").should("eq", 201);
    clearBrowserSession();
    cy.verifyEmailFromMailpit(mail);
    return signIn(mail).then(({ body }) => {
      expect(body.user.emailVerified, "compte de recette vérifié").to.eq(true);
      return { mail, token: body.accessToken };
    });
  }));

const acceptApplication = (volunteer: string, organizer: string, event: EventFixture) =>
  api<{ id: number; state: string }>(volunteer, "POST", `/task-slot/${event.slotId}/apply`, {}).then(({ status, body }) => {
    expect(status).to.eq(201);
    expect(body.state).to.eq("in_progress");
    return api(organizer, "POST", `/applications/${body.id}/decision`, { decision: "accept" })
      .its("status").should("be.oneOf", [200, 201]);
  });

interface MailSummary { ID: string; Subject: string; To: { Address: string }[] }
interface MailMessage { Text: string }

const waitForMail = (recipient: string, subject: string, deadline = Date.now() + 75_000): Cypress.Chainable<MailMessage> =>
  cy.request<{ messages: MailSummary[] | null }>({
    url: `${MAILPIT}/api/v1/search`, qs: { query: `to:"${recipient}"` }, log: false,
  }).then(({ body }) => {
    const match = body.messages?.find((mail) =>
      mail.Subject === subject && mail.To.some(({ Address }) => Address === recipient),
    );
    if (match) {
      return cy.request<MailMessage>({ url: `${MAILPIT}/api/v1/message/${match.ID}`, log: false }).its("body", { log: false });
    }
    if (Date.now() >= deadline) throw new Error(`E-mail « ${subject} » absent de Mailpit après 75 s.`);
    return cy.wait(1000, { log: false }).then(() => waitForMail(recipient, subject, deadline));
  });

const eventCard = (name: string) => cy.contains("[data-cy=event-card]", name);
const searchUrl = (event: EventFixture) => `/recherche?q=${event.term}`;
const applyPlacesFilter = (label: string) => {
  cy.get("[data-cy=open-filters]").click();
  cy.contains('[role="dialog"] label', label).find('input[type="radio"]').check();
  cy.get("[data-cy=apply-filters]").click();
};

describe("Recette R6 — Découverte et notifications", () => {
  it("recherche et filtre un événement publié, puis ouvre la fiche publique correspondante", () => {
    discoveryEvent("Découverte").then((event) => {
      clearBrowserSession();
      cy.visit("/recherche");
      cy.get("[data-cy=search-input]").type(`${event.term}{enter}`);
      eventCard(event.name).should("be.visible");
      applyPlacesFilter("Liste d'attente possible");
      cy.get("[data-cy=no-results]").should("be.visible");
      eventCard(event.name).should("not.exist");
      applyPlacesFilter("Places disponibles");
      cy.get("[data-cy=result-count]").should("contain.text", "1 événement");
      eventCard(event.name).find(`a[href="/event/${event.id}"]`).click();
      cy.location("pathname").should("eq", `/event/${event.id}`);
      cy.contains("h1", event.name).should("be.visible");
      cy.contains("Accueil").should("be.visible");
    });
  });

  it("ajoute un favori et suit une association, les retrouve après rechargement puis les retire", () => {
    organizerSession().then(({ token }) =>
      api<Club>(token, "POST", "/club/create", {
        name: `R6 Suivi ${unique()}`, description: "Association dédiée à la vérification du suivi privé.", address,
      }).then(({ status, body: club }) => {
        expect(status).to.eq(201);
        return publishedEvent(token, club, "Favori").then((event) => {
          signIn(volunteerMail);
          cy.navigateInApp(searchUrl(event));
          cy.intercept("PUT", `**/favorites/events/${event.id}`).as("addFavorite");
          eventCard(event.name).find("[data-cy=favorite-button]").should("have.attr", "aria-pressed", "false").click();
          cy.wait("@addFavorite").its("response.statusCode").should("eq", 200);

          cy.navigateInApp(`/club/${club.id}`);
          cy.intercept("PUT", `**/club/${club.id}/follow`).as("follow");
          cy.get("[data-cy=follow-button]").should("have.attr", "aria-pressed", "false").click();
          cy.wait("@follow").its("response.statusCode").should("eq", 200);

          cy.visit("/mes-favoris");
          cy.intercept("DELETE", `**/favorites/events/${event.id}`).as("removeFavorite");
          eventCard(event.name).find("[data-cy=favorite-button]").should("have.attr", "aria-pressed", "true").click();
          cy.wait("@removeFavorite").its("response.statusCode").should("eq", 200);
          eventCard(event.name).should("not.exist");
          cy.contains('[role="tab"]', "Associations suivies").click();
          cy.intercept("DELETE", `**/club/${club.id}/follow`).as("unfollow");
          cy.contains("[data-cy=followed-organization]", club.name).contains("button", "Ne plus suivre").click();
          cy.wait("@unfollow").its("response.statusCode").should("eq", 200);
          cy.reload();
          cy.contains("[data-cy=followed-organization]", club.name).should("not.exist");
          cy.contains('[role="tab"]', /^Événements$/).click();
          eventCard(event.name).should("not.exist");
        });
      }),
    );
  });

  it("enregistre une recherche, restaure ses critères et la supprime", () => {
    discoveryEvent("Recherche").then((event) => {
      const name = `Recherche R6 ${event.term}`;
      signIn(volunteerMail);
      cy.navigateInApp(`${searchUrl(event)}&availability=available`);
      eventCard(event.name).should("be.visible");
      cy.contains("button", "Enregistrer cette recherche").click();
      cy.get('[role="dialog"]').within(() => {
        cy.get("input").clear().type(name);
        cy.contains("button", /^Enregistrer$/).click();
      });
      cy.contains("Recherche enregistrée.").should("be.visible");
      cy.visit("/mes-recherches");
      cy.contains("[data-cy=saved-search]", name).contains("a", "Voir les résultats").click();
      cy.location("search").should("include", `q=${event.term}`).and("include", "availability=available");
      eventCard(event.name).should("be.visible");
      cy.navigateInApp("/mes-recherches");
      cy.contains("[data-cy=saved-search]", name).contains("button", "Supprimer").click();
      cy.intercept("DELETE", "**/saved-searches/*").as("removeSearch");
      cy.get('[role="dialog"]').contains("button", /^Supprimer$/).click();
      cy.wait("@removeSearch").its("response.statusCode").should("be.oneOf", [200, 204]);
      cy.reload();
      cy.get("[data-cy=saved-count]").should("be.visible");
      cy.contains("[data-cy=saved-search]", name).should("not.exist");
    });
  });

  it("retrouve un lieu privé et télécharge le calendrier de ses missions confirmées", () => {
    organizerSession().then(({ token, club }) => publishedEvent(token, club, "Calendrier").then((event) =>
      verifiedVolunteer("calendrier").then(({ token: volunteer }) => {
        const place = { name: "Lieu de recette", label: "Montreuil (93100)", lat: 48.8638, lng: 2.4485, radiusKm: 20, isPrimary: true };
        api(volunteer, "POST", "/me/places", place).its("status").should("eq", 201);
        acceptApplication(volunteer, token, event);

        cy.visit("/parametres");
        cy.contains("Lieu de recette").should("be.visible");
        cy.contains("Montreuil (93100) · rayon 20 km").should("be.visible");
        cy.navigateInApp(`/mes-engagements?vue=agenda&date=${event.slotStart.slice(0, 10)}`);
        cy.contains("[data-cy=calendar-entry]", event.name).should("be.visible");
        cy.intercept("GET", "**/engagements/calendar.ics").as("ics");
        cy.get("[data-cy=export-ics]").click();
        cy.wait("@ics").then(({ response }) => {
          expect(response?.statusCode).to.eq(200);
          expect(response?.headers["content-type"]).to.include("text/calendar");
          expect(response?.headers["content-disposition"]).to.include("benevolink-engagements.ics");
        });
        cy.readFile(`${Cypress.config("downloadsFolder")}/benevolink-engagements.ics`).should((file: string) => {
          const date = event.slotStart.replace(/[-:]/g, "").replace(".000", "");
          expect(file).to.include("BEGIN:VCALENDAR").and.to.include("END:VCALENDAR");
          expect(file.match(/BEGIN:VEVENT/g)).to.have.length(1);
          expect(file).to.include(`DTSTART:${date}`).and.to.include(`SUMMARY:Accueil — ${event.name}`);
        });
      }),
    ));
  });

  it("reçoit la confirmation de candidature dans Mailpit et dans l’application, puis conserve lecture et préférence", () => {
    organizerSession().then(({ token, club }) => publishedEvent(token, club, "Confirmation").then((event) =>
      verifiedVolunteer("notification").then(({ mail, token: volunteer }) => {
        acceptApplication(volunteer, token, event);
        const subject = `Candidature acceptée — ${event.name}`;
        waitForMail(mail, subject).then(({ Text }) => {
          expect(Text, "contenu de la confirmation reçue").to.include(event.name).and.to.include("/mes-candidatures");
        });

        cy.navigateInApp("/mes-notifications");
        cy.contains("button", /^Non lues/).click();
        cy.intercept("POST", "**/notifications/*/read").as("read");
        cy.contains("button", event.name).should("contain.text", "Candidature acceptée").within(() => {
          cy.get('[aria-label="Non lue"]').should("exist");
        }).click();
        cy.wait("@read").its("response.statusCode").should("be.oneOf", [200, 201, 204]);
        cy.location("pathname").should("eq", "/mes-candidatures");
        cy.visit("/mes-notifications");
        cy.contains("button", event.name).find('[aria-label="Non lue"]').should("not.exist");
        cy.contains("button", /^Non lues/).click();
        cy.contains("Tout est lu").should("be.visible");

        const reminder = () => cy.contains("label", "Rappel de favori").parent().find('input[role="switch"]');
        cy.contains("a", "Préférences").click();
        cy.intercept("PATCH", "**/notifications/preferences").as("preferences");
        reminder().should("not.be.checked").check();
        cy.wait("@preferences").its("response.body").should("include", { favoriteReminder: true });
        cy.reload();
        reminder().should("be.checked");
      }),
    ));
  });

  it("vérifie l’adresse et réinitialise le mot de passe via les liens réellement reçus", () => {
    cy.signupApi("r6securite").then(({ mail }) => {
      cy.verifyEmailFromMailpit(mail);
      signIn(mail).its("body.user.emailVerified").should("eq", true);
      clearBrowserSession();
      cy.visit("/mot-de-passe-oublie");
      cy.intercept("POST", "**/auth/password/forgot").as("resetRequest");
      cy.get("#forgot-mail").type(mail);
      cy.get('button[type="submit"]').click();
      cy.wait("@resetRequest").its("response.statusCode").should("eq", 202);
      cy.contains("[role=status]", "Si un compte existe pour cette adresse, un e-mail vient d'être envoyé.").should("be.visible");

      waitForMail(mail, "Réinitialisation de votre mot de passe").then(({ Text }) => {
        const link = Text.match(/https?:\/\/[^\s<>]*\/reinitialiser-mot-de-passe\?token=[^\s<>&]+/)?.[0];
        assert.isTrue(Boolean(link), "lien de réinitialisation présent");
        const url = new URL(link!);
        expect(url.origin).to.eq(new URL(String(Cypress.config("baseUrl"))).origin);
        passwords().then((password) => {
          let replacement: string;
          do {
            replacement = crypto.randomUUID();
          } while (replacement === password);

          cy.visit(`${url.pathname}${url.search}`, { log: false });
          cy.get("#reset-password").type(replacement, { log: false });
          cy.get("#reset-confirm").type(replacement, { log: false });
          cy.get('button[type="submit"]').click();
          cy.contains("h1", "Mot de passe modifié").should("be.visible");
          signIn(mail, replacement).its("body.user.emailVerified").should("eq", true);
        });
      });
    });
  });
});
