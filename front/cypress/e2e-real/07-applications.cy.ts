/// <reference types="cypress" />
// Recette R1, backend RÉEL (benevolink_e2e) : candidatures, décisions de l'équipe, listes d'attente,
// propositions de place, refus métier (auto-décision, chevauchement, adresse non vérifiée, exclusion)
// et désistements (anticipé, tardif avec justificatif examiné par l'équipe).
//
// Données : personnages de la seed de recette (aucune inscription : la limite de 10 inscriptions par
// heure est déjà consommée par les specs 02 à 06). Les créneaux sont choisis par l'API au moment du
// test (libre ou complet, sans chevauchement avec les engagements du personnage) : aucun identifiant
// numérique codé en dur. Chaque test utilise des personnages qui lui sont propres.
// Les règles fines (capacité sous verrou, concurrence…) restent couvertes par les tests d'intégration.
//
// Le parcours de désistement vérifie la quarantaine et les verdicts de ClamAV sur deux PDF.
// La fixture EICAR est un PDF passif dont un flux de données contient le marqueur standard.
//
// Non-régression R1 : confirmation de candidature et de liste d'attente lisible malgré la mise à jour
// du créneau, message de désistement affiché alors que la mission quitte la liste, état d'analyse du
// justificatif visible du bénévole.
import type { Interception } from "cypress/types/net-stubbing";
import { API } from "../support/e2e-real";

const mailOf = (key: string) => `${key}@recette.benevolink.test`;

/** Même règle que la seed (`seed-users.ts`) : adresse = prénom.nom sans accents. */
const slug = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z]+/g, "-")
    .replace(/^-|-$/g, "");
const keyFromName = (name: string) => {
  const [first, ...rest] = name.trim().split(/\s+/);
  return `${slug(first)}.${slug(rest.join(" "))}`;
};

/** Un membre de l'équipe de chaque association de la seed (`seed-data-orgs.ts`). */
const TEAM_OF: Record<string, string> = {
  "Entraide Alimentaire Lyonnaise": "lea.lefebvre",
  "Les Jardins Partagés du Vieux-Lille": "julien.bernard",
  "Courir Ensemble Nantes": "lucas.david",
  "Festival des Arts de Rue de Montreuil": "louis.roux",
  "Littoral Propre Méditerranée": "claire.robert",
  "Maraude Solidaire Bordelaise": "sarah.vincent",
  "Soutien Scolaire Toulousain": "isabelle.petit",
  "Refuge des Quatre Pattes": "maxime.fournier",
  "Atelier Vélo Solidaire Rennais": "nathalie.leroy",
  "Lien Seniors Strasbourg": "pierre.moreau",
  "Montagne Pour Tous Annecy": "emilie.simon",
  "Concerts Solidaires de Grenoble": "hugo.michel",
};

const HOUR = 3_600_000;
const unique = (label: string) => `${label} R1-${Date.now().toString(36)}`;

interface Slot {
  id: number;
  start: string;
  end: string;
  status: string;
  availability?: string;
  remaining?: number;
}
interface Task {
  id: number;
  name: string;
  status: string;
  slots: Slot[];
}
interface EventDetail {
  id: number;
  name: string;
  organization: { name: string };
  task: Task[];
}
interface MineSlot {
  id: number;
  start: string;
  end: string;
  task: { id: number; name: string };
  event: { id: number; name: string };
}
interface Mine {
  applications: {
    id: number;
    state: string;
    message: string | null;
    slot: MineSlot;
    offer: { id: number; status: string } | null;
  }[];
  assignments: { id: number; status: string; cancel_reason?: string | null; slot: MineSlot }[];
}
interface Pick {
  event: EventDetail;
  task: Task;
  slot: Slot;
  /** Rang du créneau dans la carte de la mission (même filtre que `TaskPublicCard`) */
  index: number;
}

// ── Session et API ───────────────────────────────────────────────────────────────────────────

/** Change de personnage : session vidée, connexion par le formulaire, jeton d'accès conservé pour les contrôles d'API. */
const signIn = (key: string): Cypress.Chainable<string> => {
  cy.clearAllCookies();
  cy.clearAllLocalStorage();
  cy.clearAllSessionStorage();
  cy.loginUi(mailOf(key));
  return cy.get<Interception["response"]>("@loginResponse").then((response) => {
    const token = response?.body?.accessToken as string | undefined;
    expect(token, `jeton d'accès de ${key}`).to.be.a("string");
    return token as string;
  });
};

const api = (token: string, method: string, url: string, body?: object) =>
  cy.request({
    method,
    url: `${API}${url}`,
    body,
    headers: { Authorization: `Bearer ${token}` },
    failOnStatusCode: false,
  });

const mine = (token: string) =>
  api(token, "GET", "/applications/mine").then((res) => {
    expect(res.status).to.eq(200);
    return res.body as Mine;
  });

/** Événement publié retrouvé par son titre exact (recherche publique), puis sa fiche. */
const eventByName = (name: string): Cypress.Chainable<EventDetail> =>
  cy.request(`${API}/discovery/search?q=${encodeURIComponent(name)}`).then((res) => {
    const found = (res.body.items as { id: number; name: string }[]).find((e) => e.name === name);
    expect(found, `événement « ${name} » publié dans benevolink_e2e`).to.be.an("object");
    return cy.request(`${API}/event/${found!.id}`).its("body");
  });

const overlaps = (a: { start: string; end: string }, b: { start: string; end: string }) =>
  new Date(a.start) < new Date(b.end) && new Date(b.start) < new Date(a.end);

/**
 * Créneau du bon état (libre ou complet), à venir, sur une mission où le personnage n'a encore rien
 * (carte sans ambiguïté), sans chevauchement avec ses candidatures et missions en cours.
 */
const pickSlot = (
  event: EventDetail,
  me: Mine,
  opts: { availability: "open" | "full"; minLeadHours: number; excludeSlotId?: number },
): Pick => {
  const now = Date.now();
  const busy = [
    ...me.applications.filter((a) => ["in_progress", "waitlisted", "accept"].includes(a.state)).map((a) => a.slot),
    ...me.assignments.filter((a) => a.status !== "cancelled").map((a) => a.slot),
  ];
  const usedTasks = new Set([...me.applications.map((a) => a.slot.task.id), ...me.assignments.map((a) => a.slot.task.id)]);
  for (const task of event.task) {
    if (usedTasks.has(task.id)) continue;
    const visible = task.slots.filter((s) => s.status !== "cancelled" || task.status === "canceled");
    const index = visible.findIndex(
      (s) =>
        s.id !== opts.excludeSlotId &&
        s.status === "open" &&
        s.availability === opts.availability &&
        new Date(s.start).getTime() > now + opts.minLeadHours * HOUR &&
        !busy.some((b) => overlaps(b, s)),
    );
    if (index >= 0) return { event, task, slot: visible[index], index };
  }
  throw new Error(`Aucun créneau « ${opts.availability} » utilisable sur « ${event.name} » pour ce personnage (seed à réinitialiser ?)`);
};

// ── Interface ────────────────────────────────────────────────────────────────────────────────

/** Ligne du créneau sur la fiche événement : carte de la mission, puis rang du créneau. */
const slotRow = (p: Pick) =>
  cy
    .contains("h3", new RegExp(`^${Cypress._.escapeRegExp(p.task.name)}$`))
    .closest("li")
    .find(".divide-y > div")
    .eq(p.index);

/** Éléments contenant TOUS les textes donnés. */
const withTexts = (selector: string, ...texts: string[]) =>
  cy.get(selector).filter((_, el) => texts.every((t) => (el.textContent ?? "").includes(t)));

const dialog = () => cy.get("[role=dialog]").last();
const chip = (label: string | RegExp) => cy.contains("[role=group] button", label);

const openMyApplications = () => {
  cy.navigateInApp("/mes-candidatures");
  cy.contains("h1", "Mes candidatures").should("be.visible");
};

// ── Tests ────────────────────────────────────────────────────────────────────────────────────

describe("Candidatures : dépôt, décisions de l'équipe et désistements", () => {
  it("candidature → « Mes candidatures » → acceptation par l'équipe → mission confirmée → désistement anticipé", () => {
    const volunteer = "tom.joly";
    const team = "hugo.michel";
    const message = unique("Disponible toute la soirée");
    let pick: Pick;
    let teamToken: string;

    signIn(volunteer).then((token) =>
      eventByName("Concert de soutien de l’hiver").then((event) =>
        mine(token).then((me) => {
          pick = pickSlot(event, me, { availability: "open", minLeadHours: 72 });
        }),
      ),
    );

    // Bénévole : candidature depuis la fiche de l'événement
    cy.then(() => cy.navigateInApp(`/event/${pick.event.id}`));
    cy.then(() => slotRow(pick).contains("button", "Candidater").click());
    dialog().should("contain", "Candidater à ce créneau").find("textarea").type(message);
    cy.intercept("POST", "**/task-slot/*/apply").as("apply");
    dialog().contains("button", "Envoyer ma candidature").click();
    cy.wait("@apply").its("response.statusCode").should("eq", 201);
    // Le créneau affiche déjà son nouvel état, la confirmation reste lisible dans la fenêtre
    cy.then(() => slotRow(pick).should("contain", "En attente de réponse"));
    dialog().should("contain", "Candidature envoyée. L'organisateur doit la valider : vous n'êtes pas encore affecté à ce créneau.");
    dialog().contains("a", "Mes candidatures").click();
    cy.location("pathname").should("eq", "/mes-candidatures");
    cy.get("[role=dialog]").should("not.exist");
    cy.then(() => withTexts('section[aria-labelledby="apps-title"] article', pick.event.name, pick.task.name).should("have.length", 1).and("contain", "En attente de réponse"));
    // Persistance après actualisation, et état reporté sur la fiche de l'événement
    cy.reload();
    cy.then(() => withTexts('section[aria-labelledby="apps-title"] article', pick.event.name, pick.task.name).should("contain", "En attente de réponse"));
    cy.then(() => cy.navigateInApp(`/event/${pick.event.id}`));
    cy.then(() => slotRow(pick).should("contain", "En attente de réponse").and("not.contain", "Candidater"));

    // Équipe : la candidature (avec son message) est à traiter, puis acceptée
    signIn(team).then((token) => {
      teamToken = token;
    });
    cy.then(() => cy.navigateInApp(`/event/${pick.event.id}/candidatures`));
    cy.contains("h1", "Candidatures").should("be.visible");
    withTexts("li", message).should("have.length", 1).as("card");
    cy.get("@card").contains("button", "Accepter").click();
    dialog().should("contain", "Accepter cette candidature ?").contains("button", /^Accepter$/).click();
    cy.contains(/Candidature de .+ acceptée : mission confirmée\./).should("be.visible");
    chip("Acceptées").click();
    withTexts("li", message).should("contain", "acceptée le");
    cy.reload();
    chip("Acceptées").click();
    withTexts("li", message).should("have.length", 1);
    cy.then(() =>
      api(teamToken, "GET", `/event/${pick.event.id}/applications`).then((res) => {
        const app = (res.body.applications as { message: string; state: string }[]).find((a) => a.message === message);
        expect(app?.state, "état vu par l'API (équipe)").to.eq("accept");
      }),
    );

    // Bénévole : mission confirmée, puis désistement à plus de 48 h (libre, immédiat)
    signIn(volunteer);
    openMyApplications();
    cy.then(() => withTexts('section[aria-labelledby="missions-title"] article', pick.event.name, pick.task.name).as("mission"));
    cy.get("@mission").should("contain", "Confirmée").contains("button", "Me désister").click();
    dialog().should("contain", "Plus de 48 h avant le début : désistement libre, sans pénalité.");
    dialog().find("textarea").type("Empêchement professionnel (recette R1)");
    cy.intercept("POST", "**/assignments/*/withdraw").as("withdraw");
    dialog().contains("button", "Confirmer le désistement").click();
    cy.wait("@withdraw").its("response.statusCode").should("be.oneOf", [200, 201]);
    cy.get("[role=dialog]").should("not.exist");
    // La mission quitte la liste, le message reste affiché en tête de page
    cy.then(() => withTexts('section[aria-labelledby="missions-title"] article', pick.event.name, pick.task.name).should("have.length", 0));
    cy.contains(/^Désistement enregistré : votre place est libérée\.$/).should("be.visible");
    cy.reload();
    cy.then(() => withTexts('section[aria-labelledby="missions-title"] article', pick.event.name, pick.task.name).should("have.length", 0));
    chip(/^Historique/).click();
    cy.then(() =>
      withTexts("li", pick.event.name, pick.task.name, "Mission · Annulée").should("have.length.at.least", 1).first().should("contain", "Désistement libre"),
    );

    // Cohérence côté équipe (API) : désistement anticipé enregistré, place de nouveau libre
    cy.then(() =>
      api(teamToken, "GET", `/event/${pick.event.id}/withdrawals`).then((res) => {
        const w = (res.body as { slot: { id: number }; late: boolean; status: string; reason: string | null }[]).find(
          (x) => x.slot.id === pick.slot.id && x.reason === "Empêchement professionnel (recette R1)",
        );
        expect(w, "désistement visible par l'équipe").to.be.an("object");
        expect(w!.late).to.eq(false);
        expect(w!.status).to.eq("not_required");
      }),
    );
    cy.then(() =>
      cy.request(`${API}/event/${pick.event.id}`).then((res) => {
        const slot = (res.body as EventDetail).task.flatMap((t) => t.slots).find((s) => s.id === pick.slot.id)!;
        expect(slot.remaining, "place libérée").to.eq(pick.slot.remaining);
      }),
    );
  });

  it("refus motivé par l'équipe : motif affiché au bénévole, historique persistant, nouvelle candidature puis retrait", () => {
    const volunteer = "valentin.gaillard";
    const team = "camille.martin";
    const message = unique("Je peux aider à la distribution");
    const note = "Équipe déjà constituée sur ce créneau (recette R1)";
    const eventName = unique("Concert de soutien — refus motivé");
    let volunteerToken: string;
    let eventStart: number;
    let pick: Pick;

    // Préparer un créneau propre au test, après les engagements du bénévole de la seed.
    signIn(volunteer).then((token) => {
      volunteerToken = token;
      return mine(token).then((me) => {
        const occupiedSlots = [...me.applications, ...me.assignments].map(({ slot }) => slot);
        const latestEnd = Math.max(Date.now(), ...occupiedSlots.map(({ end }) => Date.parse(end)));
        const day = new Date(latestEnd + 4 * 24 * HOUR);
        eventStart = day.setUTCHours(10, 0, 0, 0);
      });
    });

    signIn(team).then((token) =>
      api(token, "GET", "/event/managed").then((res) => {
        expect(res.status).to.eq(200);
        const organization = (res.body.organizations as { id: number; name: string }[]).find(
          ({ name }) => name === "Concerts Solidaires de Grenoble",
        );
        expect(organization, "association gérée par Camille").to.be.an("object");
        return api(token, "POST", "/event", {
          name: eventName,
          description: "Événement dédié au refus motivé d'une candidature.",
          organization_id: organization!.id,
          address: { num: "10", street: "Rue de la République", city: "Grenoble", postal_code: "38000", country: "France" },
          StartDate: new Date(eventStart).toISOString(),
          EndDate: new Date(eventStart + 4 * HOUR).toISOString(),
          Domain: [],
        }).then(({ status, body }) => {
          expect(status, "création du brouillon").to.eq(201);
          const eventId = body.id as number;
          api(token, "POST", `/event/${eventId}/tasks`, {
            name: "Accueil du concert",
            description: "Accueillir les participants du concert.",
            type: "during",
            category: "Logistique",
            slots: [{ start: new Date(eventStart + HOUR).toISOString(), end: new Date(eventStart + 2 * HOUR).toISOString(), capacity: 2 }],
          }).its("status").should("eq", 201);
          api(token, "POST", `/event/${eventId}/publish`).its("status").should("be.oneOf", [200, 201]);
          return cy.request(`${API}/event/${eventId}`).then(({ body: event }) =>
            mine(volunteerToken).then((me) => {
              pick = pickSlot(event as EventDetail, me, { availability: "open", minLeadHours: 72 });
              return api(volunteerToken, "POST", `/task-slot/${pick.slot.id}/apply`, { message }).its("status").should("eq", 201);
            }),
          );
        });
      }),
    );

    cy.then(() => cy.navigateInApp(`/event/${pick.event.id}/candidatures`));
    withTexts("li", message).should("have.length", 1).contains("button", "Refuser").click();
    dialog().should("contain", "Refuser cette candidature ?").find("textarea").type(note);
    dialog().contains("button", "Refuser la candidature").click();
    cy.contains(/Candidature de .+ refusée\./).should("be.visible");
    chip("Refusées").click();
    withTexts("li", message).should("contain", `Motif : ${note}`);

    signIn(volunteer);
    openMyApplications();
    cy.then(() => withTexts('section[aria-labelledby="apps-title"] article', pick.event.name, pick.task.name).should("have.length", 0));
    chip(/^Historique/).click();
    cy.then(() =>
      withTexts("li", pick.event.name, pick.task.name, "Candidature · Refusée").should("have.length", 1).and("contain", `Motif de l'organisateur : « ${note} »`),
    );
    cy.reload();
    chip(/^Historique/).click();
    cy.then(() => withTexts("li", pick.event.name, pick.task.name, "Candidature · Refusée").should("have.length", 1));
    // Le créneau reste ouvert : le bénévole candidate de nouveau (confirmation lisible)…
    cy.then(() => cy.navigateInApp(`/event/${pick.event.id}`));
    cy.then(() => slotRow(pick).contains("button", "Candidater").click());
    cy.intercept("POST", "**/task-slot/*/apply").as("reapply");
    dialog().contains("button", "Envoyer ma candidature").click();
    cy.wait("@reapply").its("response.statusCode").should("eq", 201);
    dialog().should("contain", "Candidature envoyée.");
    dialog().contains("a", "Mes candidatures").click();

    // …puis la retire : message visible une seule fois malgré le départ de la carte, statut persistant
    cy.then(() =>
      withTexts('section[aria-labelledby="apps-title"] article', pick.event.name, pick.task.name).contains("button", "Retirer ma candidature").click(),
    );
    dialog().should("contain", "Retirer cette candidature ?").contains("button", /^Retirer$/).click();
    cy.then(() => withTexts('section[aria-labelledby="apps-title"] article', pick.event.name, pick.task.name).should("have.length", 0));
    cy.contains(/^Candidature retirée\.$/).should("be.visible");
    cy.get("body").then(($b) => {
      // Éléments portant eux-mêmes le texte (nœud texte direct), quelle que soit la structure de l'alerte
      const n = [...$b.find("*")].filter((el) =>
        [...el.childNodes].some((c) => c.nodeType === 3 && c.textContent?.trim() === "Candidature retirée."),
      ).length;
      expect(n, "message affiché une seule fois").to.eq(1);
    });
    cy.reload();
    cy.contains("h1", "Mes candidatures").should("be.visible");
    cy.contains("Candidature retirée.").should("not.exist");
    chip(/^Historique/).click();
    cy.then(() => withTexts("li", pick.event.name, pick.task.name, "Candidature · Retirée").should("have.length", 1));
    cy.then(() => withTexts("li", pick.event.name, pick.task.name, "Candidature · Refusée").should("have.length", 1));
    cy.then(() => cy.navigateInApp(`/event/${pick.event.id}`));
    cy.then(() => slotRow(pick).contains("button", "Candidater").should("be.visible"));
  });
});

describe("Listes d'attente et propositions de place", () => {
  it("créneau complet : inscription en liste d'attente avec rang, refus SLOT_FULL sans liste, vue de l'équipe", () => {
    const volunteer = "theo.henry";
    const team = "maxime.fournier";
    const message = unique("Disponible si une place se libère");
    let pick: Pick;
    let other: Pick | undefined;
    let volunteerToken: string;

    signIn(volunteer).then((token) => {
      volunteerToken = token;
      eventByName("Portes ouvertes du refuge").then((event) =>
        mine(token).then((me) => {
          pick = pickSlot(event, me, { availability: "full", minLeadHours: 24 });
          try {
            other = pickSlot(event, me, { availability: "full", minLeadHours: 24, excludeSlotId: pick.slot.id });
          } catch {
            other = undefined;
          }
        }),
      );
    });

    cy.then(() => cy.navigateInApp(`/event/${pick.event.id}`));
    cy.then(() => slotRow(pick).should("contain", "Complet").contains("button", "Liste d'attente").click());
    dialog().should("contain", "Rejoindre la liste d'attente").and("contain", "Ce créneau est complet.");
    dialog().find("textarea").type(message);
    cy.intercept("POST", "**/task-slot/*/apply").as("apply");
    dialog().contains("button", "Rejoindre la liste").click();
    cy.wait("@apply").its("response.statusCode").should("eq", 201);
    cy.then(() => slotRow(pick).invoke("text").should("match", /Liste d'attente · n°\d+/));
    dialog().should("contain", "Vous êtes inscrit sur la liste d'attente. Si une place se libère, elle pourra vous être proposée : vous devrez alors l'accepter.");
    dialog().contains("a", "Mes candidatures").click();
    cy.location("pathname").should("eq", "/mes-candidatures");
    cy.then(() =>
      withTexts('section[aria-labelledby="apps-title"] article', pick.event.name, pick.task.name)
        .should("have.length", 1)
        .and("contain", "Créneau complet : si une place se libère")
        .invoke("text")
        .should("match", /Liste d'attente · n°\d+/),
    );
    cy.reload();
    cy.then(() => withTexts('section[aria-labelledby="apps-title"] article', pick.event.name, pick.task.name).invoke("text").should("match", /Liste d'attente · n°\d+/));

    // API : candidature directe sur un créneau complet sans demander la liste d'attente → 409 SLOT_FULL
    cy.then(() => {
      if (!other) {
        Cypress.log({ name: "R1", message: "Second créneau complet indisponible : contrôle SLOT_FULL non exécuté" });
        return;
      }
      api(volunteerToken, "POST", `/task-slot/${other.slot.id}/apply`, { waitlist: false }).then((res) => {
        expect(res.status).to.eq(409);
        expect(res.body.code).to.eq("SLOT_FULL");
        expect(res.body.message).to.eq("Ce créneau est complet : vous pouvez rejoindre sa liste d’attente.");
      });
    });

    // Équipe : le bénévole figure dans la liste d'attente du créneau, à son rang ; aucune place à proposer
    signIn(team).then((token) =>
      api(token, "GET", `/event/${pick.event.id}/applications`).then((res) => {
        const app = (res.body.applications as { message: string; state: string; waitlistPosition: number; volunteer: { name: string } }[]).find(
          (a) => a.message === message,
        )!;
        expect(app.state).to.eq("waitlisted");
        cy.navigateInApp(`/event/${pick.event.id}/candidatures`);
        chip(/^Listes d'attente/).click();
        withTexts("ol > li", app.volunteer.name)
          .should("have.length", 1)
          .and("contain", String(app.waitlistPosition))
          .contains("button", "Proposer la place")
          .should("be.disabled");
      }),
    );
  });

  it("proposition de place : refusée par le bénévole (sortie de liste), proposée au suivant puis acceptée", () => {
    const team = "antoine.durand";
    let offered: Mine["applications"][number];
    let teamToken: string;
    let nextName: string;
    let nextToken: string;

    // Bénévole avec une proposition en attente (seed : jules.boyer, refuge)
    signIn("jules.boyer").then((token) =>
      mine(token).then((me) => {
        offered = me.applications.find((a) => a.offer?.status === "pending" && a.slot.event.name === "Portes ouvertes du refuge")!;
        expect(offered, "proposition de place en attente (seed)").to.be.an("object");
      }),
    );
    openMyApplications();
    cy.contains("h2", "Places proposées").should("be.visible");
    cy.then(() => withTexts('section[aria-labelledby="offers-title"] article', offered.slot.event.name, offered.slot.task.name).should("contain", "Place proposée"));
    cy.then(() => withTexts('section[aria-labelledby="offers-title"] article', offered.slot.event.name, offered.slot.task.name).contains("button", "Refuser et quitter la liste").click());
    dialog().should("contain", "Refuser la place proposée ?").contains("button", "Refuser la place").click();
    cy.contains("Place refusée : vous avez quitté la liste d'attente de ce créneau.").should("be.visible");
    cy.reload();
    cy.contains("h1", "Mes candidatures").should("be.visible");
    cy.contains("h2", "Places proposées").should("not.exist");
    chip(/^Historique/).click();
    cy.then(() => withTexts("li", offered.slot.event.name, offered.slot.task.name, "Candidature · Retirée").should("have.length.at.least", 1));

    // Équipe : la place redevient libre et est proposée au premier de la liste d'attente
    signIn(team).then((token) => {
      teamToken = token;
      api(token, "GET", `/event/${offered.slot.event.id}/applications`).then((res) => {
        const slot = (res.body.slots as { id: number; free: number; offered: number }[]).find((s) => s.id === offered.slot.id)!;
        expect(slot.free, "place libérée par le refus").to.eq(1);
        const next = (res.body.applications as { slotId: number; state: string; waitlistPosition: number; volunteer: { name: string } }[])
          .filter((a) => a.slotId === offered.slot.id && a.state === "waitlisted")
          .sort((a, b) => a.waitlistPosition - b.waitlistPosition)[0];
        expect(next, "bénévole suivant en liste d'attente (seed)").to.be.an("object");
        nextName = next.volunteer.name;
      });
    });
    cy.then(() => cy.navigateInApp(`/event/${offered.slot.event.id}/candidatures`));
    chip(/^Listes d'attente/).click();
    cy.then(() => withTexts("ol > li", nextName).contains("button", "Proposer la place").should("be.enabled").click());
    dialog().should("contain", "Proposer la place ?").contains("button", "Proposer la place").click();
    cy.then(() => cy.contains(`Place proposée à ${nextName}.`).should("be.visible"));
    cy.then(() => withTexts("ol > li", nextName).should("contain", "Place proposée"));

    // Bénévole suivant : accepte la place → mission confirmée, persistante
    cy.then(() =>
      signIn(keyFromName(nextName)).then((token) => {
        nextToken = token;
      }),
    );
    openMyApplications();
    cy.then(() =>
      withTexts('section[aria-labelledby="offers-title"] article', offered.slot.event.name, offered.slot.task.name).contains("button", "Accepter la place").click(),
    );
    cy.contains("Place acceptée : votre mission est confirmée.").should("be.visible");
    cy.reload();
    cy.then(() =>
      withTexts('section[aria-labelledby="missions-title"] article', offered.slot.event.name, offered.slot.task.name).should("have.length.at.least", 1).and("contain", "Confirmée"),
    );
    cy.then(() =>
      mine(nextToken).then((me) => {
        expect(
          me.assignments.some((a) => a.slot.id === offered.slot.id && a.status === "active"),
          "mission active sur le créneau proposé",
        ).to.eq(true);
      }),
    );
    cy.then(() =>
      api(teamToken, "GET", `/event/${offered.slot.event.id}/applications`).then((res) => {
        const slot = (res.body.slots as { id: number; free: number; offered: number }[]).find((s) => s.id === offered.slot.id)!;
        expect(slot.offered, "plus de proposition en cours").to.eq(0);
        expect(slot.free, "place occupée").to.eq(0);
      }),
    );
  });
});

describe("Refus métier à l'acceptation ou au dépôt", () => {
  it("auto-décision : une gestionnaire ne peut ni accepter ni refuser sa propre candidature (409 SELF_DECISION)", () => {
    let app: Mine["applications"][number];
    let token: string;
    signIn("manon.garcia").then((t) => {
      token = t;
      mine(t).then((me) => {
        app = me.applications.find((a) => a.state === "in_progress" && a.message === "Je viens aussi en renfort !")!;
        expect(app, "candidature de manon.garcia dans sa propre association (seed)").to.be.an("object");
      });
    });
    cy.then(() => cy.navigateInApp(`/event/${app.slot.event.id}/candidatures`));
    withTexts("li", "Je viens aussi en renfort !").should("have.length", 1).as("card");
    cy.get("@card").contains("button", "Accepter").click();
    dialog().contains("button", /^Accepter$/).click();
    cy.contains("Vous ne pouvez pas décider de votre propre candidature.").should("be.visible");
    cy.get("@card").contains("button", "Refuser").click();
    dialog().contains("button", "Refuser la candidature").click();
    cy.contains("Vous ne pouvez pas décider de votre propre candidature.").should("be.visible");
    cy.then(() =>
      api(token, "POST", `/applications/${app.id}/decision`, { decision: "accept" }).then((res) => {
        expect(res.status).to.eq(409);
        expect(res.body.code).to.eq("SELF_DECISION");
      }),
    );
    // Rien n'a changé, ni pour l'équipe ni pour la bénévole
    cy.reload();
    withTexts("li", "Je viens aussi en renfort !").should("have.length", 1).and("contain", "Accepter");
    openMyApplications();
    cy.then(() => withTexts('section[aria-labelledby="apps-title"] article', app.slot.event.name, app.slot.task.name).should("contain", "En attente de réponse"));
  });

  it("chevauchement : acceptation bloquée par l'interface et refusée par l'API (409 SCHEDULE_OVERLAP)", () => {
    let pending: Mine["applications"][number];
    signIn("nathan.legrand").then((token) =>
      mine(token).then((me) => {
        const now = Date.now();
        const missions = me.assignments.filter((a) => a.status === "active" && new Date(a.slot.start).getTime() > now);
        pending = me.applications.find(
          (a) => a.state === "in_progress" && new Date(a.slot.start).getTime() > now && missions.some((m) => overlaps(m.slot, a.slot)),
        )!;
        expect(pending, "candidature en attente chevauchant une mission confirmée (seed)").to.be.an("object");
      }),
    );
    cy.then(() =>
      cy.request(`${API}/event/${pending.slot.event.id}`).then((res) => {
        const team = TEAM_OF[(res.body as EventDetail).organization.name];
        expect(team, "membre d'équipe connu pour cette association").to.be.a("string");
        signIn(team).then((token) => {
          cy.navigateInApp(`/event/${pending.slot.event.id}/candidatures`);
          withTexts("li", "Nathan Legrand", pending.slot.task.name)
            .filter((_, el) => (el.textContent ?? "").includes("Acceptation impossible pour l'instant"))
            .should("have.length", 1)
            .and("contain", "Le bénévole a déjà une mission confirmée sur un horaire qui chevauche.")
            .contains("button", "Accepter")
            .should("be.disabled");
          api(token, "POST", `/applications/${pending.id}/decision`, { decision: "accept" }).then((r) => {
            expect(r.status).to.eq(409);
            expect(r.body.code).to.eq("SCHEDULE_OVERLAP");
            expect(r.body.message).to.contain("chevauche une mission confirmée du bénévole");
          });
          api(token, "GET", `/event/${pending.slot.event.id}/applications`).then((r) => {
            const still = (r.body.applications as { id: number; state: string }[]).find((a) => a.id === pending.id);
            expect(still?.state, "candidature toujours à traiter").to.eq("in_progress");
          });
        });
      }),
    );
  });

  it("adresse non vérifiée : candidature refusée avec un message explicite, rien n'est enregistré (403 EMAIL_NOT_VERIFIED)", () => {
    let pick: Pick;
    let token: string;
    signIn("ines.morel").then((t) => {
      token = t;
      eventByName("Concert de soutien de l’hiver").then((event) =>
        mine(t).then((me) => {
          pick = pickSlot(event, me, { availability: "open", minLeadHours: 24 });
        }),
      );
    });
    cy.then(() => cy.navigateInApp(`/event/${pick.event.id}`));
    cy.then(() => slotRow(pick).contains("button", "Candidater").click());
    dialog().contains("button", "Envoyer ma candidature").click();
    dialog().should("contain", "Vérifiez votre adresse e-mail pour effectuer cette action.").and("not.contain", "Candidature envoyée");
    dialog().contains("button", "Annuler").click();
    cy.then(() =>
      api(token, "POST", `/task-slot/${pick.slot.id}/apply`, {}).then((res) => {
        expect(res.status).to.eq(403);
        expect(res.body.code).to.eq("EMAIL_NOT_VERIFIED");
      }),
    );
    openMyApplications();
    cy.contains("Aucune candidature").should("be.visible");
    cy.reload();
    cy.contains("Aucune candidature").should("be.visible");
  });

  it("bénévole exclu : nouvelle candidature refusée sur l'événement (403 EVENT_EXCLUDED), mission annulée visible", () => {
    let cancelled: Mine["assignments"][number];
    let pick: Pick;
    let token: string;
    signIn("eva.garnier").then((t) => {
      token = t;
      mine(t).then((me) => {
        cancelled = me.assignments.find((a) => a.status === "cancelled" && /Exclusion/.test(a.cancel_reason ?? ""))!;
        expect(cancelled, "mission annulée par exclusion (seed)").to.be.an("object");
        cy.request(`${API}/event/${cancelled.slot.event.id}`).then((res) => {
          const event = res.body as EventDetail;
          const task = event.task.find((t) => t.id === cancelled.slot.task.id)!;
          const visible = task.slots.filter((s) => s.status !== "cancelled" || task.status === "canceled");
          const index = visible.findIndex((s) => s.id === cancelled.slot.id);
          pick = { event, task, slot: visible[index], index };
        });
      });
    });
    cy.then(() => cy.navigateInApp(`/event/${pick.event.id}`));
    cy.then(() => slotRow(pick).contains("button", /^(Candidater|Liste d'attente)$/).click());
    dialog().contains("button", /^(Envoyer ma candidature|Rejoindre la liste)$/).click();
    dialog().should("contain", "Vous avez été exclu de cet événement par son organisateur : nouvelle candidature impossible.");
    dialog().contains("button", "Annuler").click();
    cy.then(() =>
      api(token, "POST", `/task-slot/${pick.slot.id}/apply`, { waitlist: true }).then((res) => {
        expect(res.status).to.eq(403);
        expect(res.body.code).to.eq("EVENT_EXCLUDED");
      }),
    );
    openMyApplications();
    chip(/^Historique/).click();
    cy.then(() => withTexts("li", pick.event.name, "Mission · Annulée").should("contain", "Exclusion de l’événement par l’organisateur"));
  });
});

interface WithdrawalWithAttachment {
  id: number;
  reason: string;
  late: boolean;
  status: string;
  attachment: { scan_status: string; purged_at: string | null } | null;
}

const waitForJustificationScan = (
  token: string,
  eventId: number,
  reason: string,
  expected: "clean" | "infected",
  deadline = Date.now() + 60_000,
): Cypress.Chainable<WithdrawalWithAttachment> =>
  api(token, "GET", `/event/${eventId}/withdrawals`).then(({ status, body }) => {
    expect(status).to.eq(200);
    const withdrawal = (body as WithdrawalWithAttachment[]).find((w) => w.reason === reason);
    assert.exists(withdrawal?.attachment, "justificatif déposé");
    const scanStatus = withdrawal!.attachment!.scan_status;
    if (scanStatus === "pending") {
      if (Date.now() >= deadline) throw new Error(`Justificatif toujours en quarantaine après 60 s (verdict attendu : ${expected}).`);
      return cy.wait(1_000, { log: false }).then(() => waitForJustificationScan(token, eventId, reason, expected, deadline));
    }
    expect(scanStatus, "verdict antivirus du justificatif").to.eq(expected);
    return cy.wrap(withdrawal!, { log: false });
  });

describe("Désistement tardif avec justificatif", () => {
  it("à moins de 48 h : motif + justificatif PDF, examen par l'équipe (motif non retenu), décision visible du bénévole", () => {
    const volunteer = "yasmine.giraud";
    const team = "sarah.vincent";
    const message = unique("Disponible pour la maraude");
    const reason = "Transport annulé au dernier moment (recette R1)";
    const note = "Merci de prévenir plus tôt (recette R1)";
    let pick: Pick;
    let teamToken: string;
    let volunteerToken: string;
    let volunteerName: string;
    let withdrawalId: number;

    // Préalable par l'API réelle : candidature puis acceptation (parcours couverts plus haut)
    signIn(team).then((token) => {
      teamToken = token;
    });
    signIn(volunteer).then((token) => {
      volunteerToken = token;
      return eventByName("Maraude de soirée — renfort").then((event) =>
        mine(token).then((me) => {
          pick = pickSlot(event, me, { availability: "open", minLeadHours: 2 });
          expect(new Date(pick.slot.start).getTime() - Date.now(), "créneau à moins de 48 h").to.be.lessThan(48 * HOUR);
          api(token, "POST", `/task-slot/${pick.slot.id}/apply`, { message }).then((res) => {
            expect(res.status).to.eq(201);
            api(teamToken, "GET", `/event/${pick.event.id}/applications`).then((r) => {
              const app = (r.body.applications as { id: number; message: string; volunteer: { name: string } }[]).find((a) => a.message === message)!;
              volunteerName = app.volunteer.name;
              api(teamToken, "POST", `/applications/${app.id}/decision`, { decision: "accept" }).its("status").should("be.oneOf", [200, 201]);
            });
          });
        }),
      );
    });

    // Bénévole : désistement tardif avec motif et PDF de test EICAR.
    openMyApplications();
    cy.then(() => withTexts('section[aria-labelledby="missions-title"] article', pick.event.name, pick.task.name).contains("button", "Me désister").click());
    dialog().should("contain", "Votre désistement est immédiat et votre place sera libérée.");
    dialog().find("textarea").type(reason);
    dialog().find('input[type="file"]').selectFile("cypress/fixtures/e2e-justificatif-eicar.pdf");
    cy.intercept("POST", "**/assignments/*/withdraw").as("withdraw");
    cy.intercept("POST", "**/withdrawals/*/attachment").as("attachment");
    dialog().contains("button", "Confirmer le désistement").click();
    cy.wait("@withdraw").its("response.statusCode").should("be.oneOf", [200, 201]);
    cy.wait("@attachment").then(({ response }) => {
      expect(response?.statusCode).to.eq(201);
      expect(response?.body.attachment.scan_status).to.eq("pending");
      withdrawalId = response!.body.id as number;
    });
    cy.get("[role=dialog]").should("not.exist");
    cy.contains("Désistement enregistré : votre place est libérée. L'organisateur examinera votre motif.").should("be.visible");

    cy.then(() => waitForJustificationScan(teamToken, pick.event.id, reason, "infected")).then((withdrawal) => {
      expect(withdrawal.id).to.eq(withdrawalId);
      assert.exists(withdrawal.attachment?.purged_at, "contenu EICAR supprimé");
      return api(volunteerToken, "GET", `/withdrawals/${withdrawalId}/attachment`).then(({ status, body }) => {
        expect(status).to.eq(410);
        expect(body.message).to.eq("Ce justificatif a été supprimé pour des raisons de sécurité.");
      });
    });

    // Le déposant remplace le PDF refusé par un PDF sain pendant que la demande est en cours d'examen.
    cy.readFile("cypress/fixtures/e2e-justificatif.pdf", null).then((content) =>
      cy.window({ log: false }).then(async (win) => {
        const formData = new FormData();
        formData.append("file", new Blob([Uint8Array.from(content)], { type: "application/pdf" }), "e2e-justificatif.pdf");
        const response = await win.fetch(`${API}/withdrawals/${withdrawalId}/attachment`, {
          method: "POST",
          headers: { Authorization: `Bearer ${volunteerToken}` },
          body: formData,
        });
        expect(response.status, "dépôt du justificatif sain").to.eq(201);
        const body = await response.json() as WithdrawalWithAttachment;
        expect(body.attachment?.scan_status).to.eq("pending");
      }),
    );
    cy.then(() => waitForJustificationScan(teamToken, pick.event.id, reason, "clean")).then((withdrawal) => {
      expect(withdrawal.id).to.eq(withdrawalId);
      expect(withdrawal.attachment?.purged_at).to.eq(null);
      expect(withdrawal.late).to.eq(true);
      expect(withdrawal.status).to.eq("pending_review");
    });
    cy.reload();
    chip(/^Historique/).click();
    cy.then(() =>
      withTexts("li", pick.event.name, pick.task.name, "e2e-justificatif.pdf")
        .should("have.length", 1)
        .and("contain", "Motif en cours d'examen")
        .invoke("text")
        .should("match", /Désistement à \d+ h du début/),
    );

    // Un bénévole tiers ne peut pas obtenir le PDF sain, même avec son identifiant.
    signIn("tom.joly").then((token) =>
      api(token, "GET", `/withdrawals/${withdrawalId}/attachment`).its("status").should("eq", 403),
    );

    // L'équipe peut télécharger le PDF après verdict sain et examiner le désistement.
    signIn(team);
    cy.then(() => cy.navigateInApp(`/event/${pick.event.id}/candidatures`));
    chip(/^Désistements/).click();
    cy.then(() =>
      withTexts("ul > li", volunteerName, reason).should("have.length", 1).as("withdrawal"),
    );
    cy.get("@withdrawal").should("contain", "Tardif").and("contain", "Motif en cours d'examen").and("contain", "e2e-justificatif.pdf");
    cy.get("@withdrawal").contains("button", "Télécharger").should("be.enabled");
    cy.readFile("cypress/fixtures/e2e-justificatif.pdf", "binary").then((expected) =>
      cy.request<string>({
        url: `${API}/withdrawals/${withdrawalId}/attachment`,
        headers: { Authorization: `Bearer ${teamToken}` },
        encoding: "binary",
      }).then(({ status, headers, body }) => {
        expect(status, "téléchargement par l'équipe").to.eq(200);
        expect(headers["content-type"]).to.contain("application/pdf");
        expect(body, "octets du justificatif sain téléchargé").to.eq(expected);
      }),
    );
    cy.get("@withdrawal").contains("button", "Examiner").click();
    dialog().should("contain", "Examiner le désistement").and("contain", "Un justificatif est joint.");
    dialog().contains("label", "Non, motif non justifié").click();
    dialog().find('input[type="checkbox"]').should("be.checked");
    dialog().find("textarea").type(note);
    dialog().contains("button", "Enregistrer la décision").click();
    cy.contains("Motif non retenu : pénalité de karma applicable (enregistrée, aucun score modifié).").should("be.visible");
    cy.reload();
    chip(/^Désistements/).click();
    chip(/^Tous/).click();
    cy.then(() =>
      withTexts("ul > li", volunteerName, reason)
        .should("contain", "Motif non retenu")
        .and("contain", "pénalité de karma applicable")
        .and("contain", `« ${note} »`)
        .contains("button", "Examiner")
        .should("not.exist"),
    );

    // Bénévole : décision et note visibles
    signIn(volunteer);
    openMyApplications();
    chip(/^Historique/).click();
    cy.then(() =>
      withTexts("li", pick.event.name, pick.task.name, "e2e-justificatif.pdf").should("contain", "Motif non retenu").and("contain", `« ${note} »`),
    );
  });
});
