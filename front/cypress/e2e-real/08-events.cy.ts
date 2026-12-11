/// <reference types="cypress" />
// Recette R2, backend RÉEL (benevolink_e2e) : organisation des événements.
//  - Événements : brouillon (création, modification, suppression), publication refusée puis réussie,
//    modification d'un événement publié, annulation et conséquences pour le bénévole.
//  - Missions et créneaux : catégorie, modèle de mission, lieu spécifique et informations pratiques,
//    ajout et modification de créneaux, fermeture des inscriptions, annulation d'un créneau et refus
//    d'annuler le dernier (409 LAST_SLOT).
//  - Reports : aperçu des conséquences, reconfirmation acceptée et refusée, statuts cohérents.
//  - Co-organisation : désignation, droits permis et refusés, rôle conservé après la perte de
//    l'affectation, retrait, transfert de la responsabilité principale, « Mes événements » délégué.
//
// Données : personnages de la seed (aucune inscription). Chaque test crée son propre événement dans
// l'association de Nicolas Thomas (« Festival des Arts de Rue de Montreuil »), à un jour qui lui est
// propre, loin dans le futur : aucun identifiant numérique codé en dur, aucun chevauchement avec la
// seed. La préparation (événement, candidatures acceptées) passe par l'API réelle ; les parcours
// vérifiés passent par l'interface. Les règles fines (verrous, concurrence) restent couvertes par les
// tests d'intégration.
import type { Interception } from "cypress/types/net-stubbing";
import { API } from "../support/e2e-real";

const mailOf = (key: string) => `${key}@recette.benevolink.test`;
const ORG = "Festival des Arts de Rue de Montreuil";
const unique = (label: string) => `${label} R2-${Date.now().toString(36)}`;
const TZ = "Europe/Paris";

// ── Dates (heure de Paris) ───────────────────────────────────────────────────────────────────

/**
 * Fenêtre de jours propre à l'exécution (entre +100 et +399 jours) : une relance sans
 * réinitialisation ne retombe pas sur les journées déjà occupées par les mêmes bénévoles.
 */
const RUN_OFFSET = 100 + (Math.floor(Date.now() / 60_000) % 30) * 10;

/** Jour local « AAAA-MM-JJ » dans `RUN_OFFSET + days` jours. */
const dayAhead = (days: number) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(Date.now() + (RUN_OFFSET + days) * 86_400_000),
  );

/** Instant UTC (ISO) d'une heure locale de Paris. */
const parisIso = (day: string, hm: string) => {
  const [y, m, d] = day.split("-").map(Number);
  const [h, mi] = hm.split(":").map(Number);
  const naive = Date.UTC(y, m - 1, d, h, mi);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: TZ,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })
      .formatToParts(new Date(naive))
      .map((p) => [p.type, p.value]),
  );
  const asLocal = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
  return new Date(naive - (asLocal - naive)).toISOString();
};

// ── Types (sous-ensemble des réponses de l'API) ─────────────────────────────────────────────

type Slot = { id: number; start: string; end: string; capacity: number; status: string; version: number; availability: string };
type Task = {
  id: number;
  name: string;
  version: number;
  category: string | null;
  practicalInfo: Record<string, unknown> | null;
  address: { city?: string; street?: string; postal_code?: string } | null;
  slots: Slot[];
};
type EventDetail = {
  id: number;
  name: string;
  description: string;
  status: string;
  capabilities?: string[];
  task: Task[];
};
type MineAssignment = { id: number; status: string; cancel_reason: string | null; slot: { id: number; start: string } };
type Mine = { applications: { id: number; state: string; slot: { id: number } }[]; assignments: MineAssignment[] };
type Identity = { userId: number; firstName: string | null };
type CoOrganizers = {
  principal: Identity | null;
  canManage: boolean;
  canTransfer: boolean;
  coOrganizers: Identity[];
  eligible?: (Identity & { kind: string })[];
};
type SlotPlan = { from: string; to: string; capacity: number };

// ── Session et API ───────────────────────────────────────────────────────────────────────────

const seedPassword = (): Cypress.Chainable<string> =>
  cy.env<{ SEED_PASSWORD?: string }>(["SEED_PASSWORD"], { log: false }).then(({ SEED_PASSWORD }) => {
    if (typeof SEED_PASSWORD !== "string" || SEED_PASSWORD.length < 8)
      throw new Error("Variable CYPRESS_SEED_PASSWORD absente ou trop courte.");
    return SEED_PASSWORD;
  });

/**
 * Jetons d'accès de la spec (valides 30 min) : une connexion par personnage, réutilisée par les
 * contrôles d'API. Aucun test ne se déconnecte par l'interface (ce qui révoquerait ces jetons).
 */
const tokens: Record<string, string> = {};

/** Change de personnage : session vidée, connexion par le formulaire, jeton conservé. */
const signIn = (key: string): Cypress.Chainable<string> => {
  cy.clearAllCookies();
  cy.clearAllLocalStorage();
  cy.clearAllSessionStorage();
  cy.loginUi(mailOf(key));
  return cy.get<Interception["response"]>("@loginResponse").then((response) => {
    const token = response?.body?.accessToken as string | undefined;
    expect(token, `jeton d'accès de ${key}`).to.be.a("string");
    tokens[key] = token as string;
    return token as string;
  });
};

/** Jeton d'un personnage sans passer par l'interface (connexion API, 429 rejoué après Retry-After). */
const tokenOf = (key: string): Cypress.Chainable<string> => {
  if (tokens[key]) return cy.wrap(tokens[key], { log: false });
  const attempt = (password: string, left: number): void => {
    cy.request({ method: "POST", url: `${API}/auth/login`, body: { mail: mailOf(key), password }, failOnStatusCode: false, log: false }).then(
      (res) => {
        if (res.status === 429 && left > 1) {
          cy.wait(Math.min(Number(res.headers["retry-after"] ?? 60), 65) * 1000 + 500);
          attempt(password, left - 1);
          return;
        }
        expect(res.status, `connexion API de ${key}`).to.be.oneOf([200, 201]);
        tokens[key] = res.body.accessToken as string;
      },
    );
  };
  seedPassword().then((password) => attempt(password, 3));
  return cy.then(() => tokens[key]);
};

const api = (token: string | null, method: string, url: string, body?: object) =>
  cy.request({
    method,
    url: `${API}${url}`,
    body,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    failOnStatusCode: false,
  });

const eventOf = (token: string | null, id: number) =>
  api(token, "GET", `/event/${id}`).then((res) => {
    expect(res.status, `GET /event/${id}`).to.eq(200);
    return res.body as EventDetail;
  });

const mine = (token: string) =>
  api(token, "GET", "/applications/mine").then((res) => {
    expect(res.status).to.eq(200);
    return res.body as Mine;
  });

const coOrganizers = (token: string, eventId: number) =>
  api(token, "GET", `/event/${eventId}/co-organizers`).then((res) => {
    expect(res.status, "GET co-organizers").to.eq(200);
    return res.body as CoOrganizers;
  });

/** Identifiant de l'association de Nicolas, lu dans « Mes événements » (jamais codé en dur). */
const orgId = (token: string) =>
  api(token, "GET", "/event/managed").then((res) => {
    expect(res.status).to.eq(200);
    const org = (res.body.organizations as { id: number; name: string }[]).find((o) => o.name === ORG);
    expect(org, `association « ${ORG} »`).to.be.an("object");
    return org!.id;
  });

/**
 * Événement de test créé par l'API (brouillon, tâches éventuelles, publication éventuelle) :
 * journée du `day` de 8 h à 20 h (Paris), à Montreuil.
 */
const createEvent = (
  token: string,
  opts: { name: string; day: string; tasks?: { name: string; category?: string; slots: SlotPlan[] }[]; publish?: boolean },
): Cypress.Chainable<EventDetail> =>
  orgId(token).then((organizationId) =>
    api(token, "POST", "/event", {
      name: opts.name,
      description: "Événement de recette R2 : organisation, missions et créneaux.",
      organization_id: organizationId,
      address: { num: "10", street: "Rue de Paris", city: "Montreuil", postal_code: "93100", country: "France" },
      StartDate: parisIso(opts.day, "08:00"),
      EndDate: parisIso(opts.day, "20:00"),
      Domain: [],
    }).then((res) => {
      expect(res.status, "création du brouillon").to.eq(201);
      const id = res.body.id as number;
      for (const t of opts.tasks ?? [])
        api(token, "POST", `/event/${id}/tasks`, {
          name: t.name,
          description: `Mission « ${t.name} » de la recette R2.`,
          type: "during",
          ...(t.category ? { category: t.category } : {}),
          slots: t.slots.map((s) => ({ start: parisIso(opts.day, s.from), end: parisIso(opts.day, s.to), capacity: s.capacity })),
        }).its("status").should("eq", 201);
      if (opts.publish) api(token, "POST", `/event/${id}/publish`).its("status").should("be.oneOf", [200, 201]);
      return eventOf(token, id);
    }),
  );

/** Candidature du bénévole puis acceptation par l'équipe (préparation par l'API). */
const assign = (orgToken: string, volunteerKey: string, eventId: number, slotId: number) =>
  tokenOf(volunteerKey).then((vToken) => {
    api(vToken, "POST", `/task-slot/${slotId}/apply`, {}).its("status").should("eq", 201);
    api(orgToken, "GET", `/event/${eventId}/applications`).then((res) => {
      expect(res.status).to.eq(200);
      // Candidature en attente de décision : état « in_progress » dans l'API
      const app = (res.body.applications as { id: number; slotId: number; state: string; volunteer: { name: string } }[]).find(
        (a) => a.slotId === slotId && a.state === "in_progress",
      );
      expect(app, `candidature de ${volunteerKey}`).to.be.an("object");
      api(orgToken, "POST", `/applications/${app!.id}/decision`, { decision: "accept" }).its("status").should("be.oneOf", [200, 201]);
    });
    return mine(vToken).then((m) => {
      const a = m.assignments.find((x) => x.slot.id === slotId && x.status === "active");
      expect(a, `affectation de ${volunteerKey}`).to.be.an("object");
      return a!;
    });
  });

// ── Interface ────────────────────────────────────────────────────────────────────────────────

const dialog = () => cy.get("[role=dialog]").last();
const field = (label: string, tag = "input") => dialog().contains("label", label).find(tag);
const taskCard = (name: string) => cy.contains("h3", name).closest("article");
const slotRows = (name: string) => taskCard(name).find(".divide-y > div");
/** Message de succès (role=status) affiché exactement une fois. */
const statusOnce = (text: string) =>
  cy.get("[role=status]").filter(`:contains("${text}")`).should("have.length", 1).and("be.visible");
const managementPanel = () => cy.get('section[aria-label="Gestion de l\'événement"]');

// ── Tests ────────────────────────────────────────────────────────────────────────────────────

describe("Événements : brouillon, publication, modification et annulation", () => {
  it("brouillon : création par le formulaire, modification, invisible du public, suppression", () => {
    const day = dayAhead(1);
    const name = unique("Brouillon");
    signIn("nicolas.thomas").then((token) => {
      cy.intercept("POST", "**/event").as("createEvent");
      cy.navigateInApp("/event/create");
      cy.get("#evt-org").select(ORG);
      cy.get("#evt-name").type(name);
      cy.get("#evt-description").type("Brouillon créé par la recette R2.");
      cy.get("#evt-start").type(`${day}T08:00`);
      cy.get("#evt-end").type(`${day}T20:00`);
      cy.get("#num").type("10");
      cy.get("#street").type("Rue de Paris");
      cy.get("#city").type("Montreuil");
      cy.get("#postal_code").type("93100");
      cy.get("#country").type("France");
      cy.contains("button", "Enregistrer le brouillon").click();

      cy.wait("@createEvent").then(({ response }) => {
        expect(response?.statusCode).to.eq(201);
        const id = response?.body.id as number;
        cy.location("pathname").should("eq", `/event/${id}/edit`);
        cy.contains("Brouillon enregistré").should("be.visible");

        // Modification du brouillon puis aperçu
        const renamed = `${name} (modifié)`;
        cy.get("#evt-name").should("have.value", name).clear().type(renamed);
        cy.contains("button", "Enregistrer et prévisualiser").click();
        cy.location("pathname").should("eq", `/event/${id}`);
        cy.contains("h1", renamed).should("be.visible");
        managementPanel().should("contain.text", "Aperçu du brouillon — invisible du public");
        eventOf(token, id).its("name").should("eq", renamed);
        // Invisible du public
        api(null, "GET", `/event/${id}`).its("status").should("be.oneOf", [403, 404]);

        // Suppression. Contrôle déterministe d'une redirection différée vers la page 404 : la liste
        // « Mes événements » est relue après la suppression, la fiche supprimée ne doit jamais l'être
        // (sa relecture renverrait 404 et l'intercepteur redirigerait vers /404).
        cy.intercept({ method: "GET", url: new RegExp(`/event/${id}$`) }).as("staleDetail");
        cy.intercept("GET", "**/event/managed*").as("managedList");
        managementPanel().contains("button", "Supprimer").click();
        dialog().should("contain.text", "Supprimer ce brouillon ?").contains("button", "Supprimer").click();
        cy.wait("@managedList").its("response.statusCode").should("eq", 200);
        cy.location("pathname").should("eq", "/mes-evenements");
        cy.get('section[aria-label="Liste de mes événements"]').should("be.visible").and("not.contain.text", renamed);
        cy.get("@staleDetail.all").should("have.length", 0);
        cy.location("pathname").should("eq", "/mes-evenements");
        cy.contains("h1", "Oups").should("not.exist");
        api(token, "GET", `/event/${id}`).its("status").should("eq", 404);

        // Accès volontaire à l'événement supprimé : la page 404 reste affichée
        cy.navigateInApp(`/event/${id}`);
        cy.location("pathname").should("eq", "/404");
        cy.contains("h1", "Oups").should("be.visible");
      });
    });
  });

  it("publication refusée tant que les conditions manquent : sans mission, puis mission sans catégorie", () => {
    const day = dayAhead(2);
    const name = unique("Publication refusée");
    signIn("nicolas.thomas").then((token) => {
      createEvent(token, { name, day }).then((event) => {
        cy.navigateInApp(`/event/${event.id}`);
        managementPanel().within(() => {
          cy.contains("button", "Publier").should("be.disabled").and("have.attr", "title", "Complétez les éléments manquants");
          cy.contains("À compléter avant publication").should("be.visible");
          cy.contains("li", "Ajoutez au moins une tâche avec ses créneaux.").should("be.visible");
        });
        // L'API refuse aussi, avec la liste des conditions manquantes
        api(token, "POST", `/event/${event.id}/publish`).then((res) => {
          expect(res.status).to.eq(400);
          expect(res.body.code).to.eq("EVENT_NOT_PUBLISHABLE");
          expect(res.body.issues).to.include("Ajoutez au moins une tâche avec ses créneaux.");
        });

        // Mission sans catégorie : admise dans un brouillon, mais bloque la publication
        managementPanel().contains("a", "Tâches et créneaux").click();
        cy.location("pathname").should("eq", `/event/${event.id}/taches`);
        cy.contains("button", "Ajouter une tâche").click();
        field("Nom").type("Accueil du public");
        field("Description", "textarea").type("Accueillir et orienter le public.");
        field("Places").clear().type("2");
        dialog().contains("button", "Créer la tâche").click();
        cy.contains("Tâche ajoutée.").should("be.visible");
        taskCard("Accueil du public").should("contain.text", "Catégorie à choisir");
        api(token, "POST", `/event/${event.id}/publish`).then((res) => {
          expect(res.status).to.eq(400);
          expect(res.body.issues).to.deep.eq(["Tâche « Accueil du public » : choisissez sa catégorie de mission."]);
        });
        // Toujours un brouillon, invisible du public
        api(null, "GET", `/event/${event.id}`).its("status").should("be.oneOf", [403, 404]);

        // Contrôle préalable affiché à l'équipe : il doit annoncer la même condition que l'API
        cy.navigateInApp(`/event/${event.id}`);
        managementPanel().within(() => {
          cy.contains("li", "Tâche « Accueil du public » : choisissez sa catégorie de mission.").should("be.visible");
          cy.contains("button", "Publier").should("be.disabled");
        });
      });
    });
  });

  it("publication après correction de la catégorie, puis modification de l'événement publié", () => {
    const day = dayAhead(3);
    const name = unique("Publication");
    signIn("nicolas.thomas").then((token) => {
      createEvent(token, { name, day, tasks: [{ name: "Accueil du public", slots: [{ from: "09:00", to: "12:00", capacity: 2 }] }] }).then((event) => {
        // Correction : catégorie choisie depuis « Tâches et créneaux »
        cy.navigateInApp(`/event/${event.id}/taches`);
        taskCard("Accueil du public").should("contain.text", "Catégorie à choisir").contains("button", "Modifier la tâche").click();
        field("Catégorie de mission", "select").select("Logistique");
        dialog().contains("button", "Enregistrer").click();
        cy.contains("Tâche modifiée.").should("be.visible");
        taskCard("Accueil du public").should("contain.text", "Logistique").and("not.contain.text", "Catégorie à choisir");

        // Publication
        cy.navigateInApp(`/event/${event.id}`);
        managementPanel().within(() => {
          cy.contains("Toutes les informations obligatoires sont renseignées").should("be.visible");
          cy.contains("button", "Publier").should("be.enabled").click();
        });
        dialog().should("contain.text", "Publier l'événement ?").contains("button", "Publier").click();
        managementPanel().should("contain.text", "Événement publié.").and("contain.text", "Visible du public, candidatures ouvertes");
        eventOf(null, event.id).its("status").should("eq", "published");

        // Modification d'un événement publié
        const description = "Description mise à jour après publication (recette R2).";
        managementPanel().contains("a", "Modifier").click();
        cy.location("pathname").should("eq", `/event/${event.id}/edit`);
        cy.get("#evt-description").clear().type(description);
        cy.contains("button", "Enregistrer et voir la fiche").click();
        cy.location("pathname").should("eq", `/event/${event.id}`);
        cy.contains("Modifications enregistrées.").should("be.visible");
        cy.contains(description).should("be.visible");
        eventOf(null, event.id).then((pub) => {
          expect(pub.status).to.eq("published");
          expect(pub.description).to.eq(description);
        });
      });
    });
  });

  it("annulation : motif obligatoire, engagements annulés, bénévole informé, événement retiré des recherches", () => {
    const day = dayAhead(4);
    const name = unique("Annulation");
    const reason = "Salle indisponible (recette R2)";
    signIn("nicolas.thomas").then((token) => {
      createEvent(token, { name, day, publish: true, tasks: [{ name: "Buvette", category: "Buvette", slots: [{ from: "10:00", to: "13:00", capacity: 2 }] }] }).then(
        (event) => {
          const slot = event.task[0].slots[0];
          assign(token, "zoe.guerin", event.id, slot.id).then((assignment) => {
            cy.navigateInApp(`/event/${event.id}`);
            managementPanel().contains("button", "Annuler l'événement").click();
            dialog().within(() => {
              cy.contains("L'annulation est définitive").should("be.visible");
              cy.get("#cancel-reason").type("Abc");
              cy.contains("button", "Confirmer l'annulation").should("be.disabled");
              cy.get("#cancel-reason").clear().type(reason);
              cy.contains("button", "Confirmer l'annulation").should("be.enabled").click();
            });
            managementPanel().should("contain.text", "Événement annulé : engagements à venir annulés et bénévoles informés.");
            managementPanel().should("contain.text", "Événement annulé — historique conservé");
            cy.contains(reason).should("be.visible");

            // Conséquences : statut public, recherche, affectation du bénévole, notification
            eventOf(null, event.id).its("status").should("eq", "cancelled");
            api(null, "GET", `/discovery/search?q=${encodeURIComponent(name)}`).then((res) => {
              expect(res.status).to.eq(200);
              expect((res.body.items as { id: number }[]).map((i) => i.id)).not.to.include(event.id);
            });
            tokenOf("zoe.guerin").then((vToken) => {
              mine(vToken).then((m) => {
                const a = m.assignments.find((x) => x.id === assignment.id);
                expect(a?.status).to.eq("cancelled");
                expect(a?.cancel_reason).to.eq(`Événement annulé : ${reason}`);
              });
              api(vToken, "GET", "/notifications").then((res) => {
                expect(res.status).to.eq(200);
                const kinds = (res.body.items as { kind: string; body?: string; title?: string }[])
                  .filter((n) => `${n.title} ${n.body}`.includes(name))
                  .map((n) => n.kind);
                expect(kinds, "notification d'annulation").to.include("event_cancelled");
              });
            });

            // Vue du bénévole : mission annulée et motif dans l'historique
            signIn("zoe.guerin");
            cy.navigateInApp("/mes-candidatures");
            cy.contains("h1", "Mes candidatures").should("be.visible");
            cy.contains("[role=group] button", /^Historique/).click();
            cy.contains("li", `Événement annulé : ${reason}`).should("be.visible").and("contain.text", "Mission · Annulée");
          });
        },
      );
    });
  });
});

describe("Missions et créneaux", () => {
  it("mission depuis un modèle : catégorie reprise, lieu spécifique et informations pratiques", () => {
    const day = dayAhead(5);
    signIn("nicolas.thomas").then((token) => {
      createEvent(token, { name: unique("Modèle"), day }).then((event) => {
        cy.navigateInApp(`/event/${event.id}/taches`);
        cy.contains("button", "Ajouter une tâche").click();
        field("Partir d'un modèle", "select").select("Tenue de la buvette");
        field("Nom").should("have.value", "Tenue de la buvette");
        field("Description", "textarea").should("contain.value", "Tenue de la buvette");
        field("Catégorie de mission", "select").should("have.value", "Buvette");
        field("Places").should("have.value", "4");

        dialog().contains("label", "Adresse différente de l'événement").find("input").check();
        field("Rue").type("Place Jean Jaurès");
        field("Ville").type("Montreuil");
        field("Code postal").type("93100");
        field("Pays").should("have.value", "France");
        dialog().contains("label", "Repas fourni").find("input").check();
        dialog().contains("label", "Parking disponible").find("input").check();
        dialog().contains("button", "Créer la tâche").click();

        cy.contains("Tâche ajoutée.").should("be.visible");
        taskCard("Tenue de la buvette").should("contain.text", "Buvette").and("contain.text", "0 / 4");
        eventOf(token, event.id).then((detail) => {
          const task = detail.task.find((t) => t.name === "Tenue de la buvette");
          expect(task?.category).to.eq("Buvette");
          expect(task?.practicalInfo).to.include({ meal: true, parking: true });
          expect(task?.address?.city).to.eq("Montreuil");
          expect(task?.address?.street).to.eq("Place Jean Jaurès");
          expect(task?.slots).to.have.length(1);
          expect(task?.slots[0].capacity).to.eq(4);
        });

        // Fiche (aperçu) : lieu de la mission et informations pratiques
        cy.contains("a", "Prévisualiser l'événement").click();
        cy.location("pathname").should("eq", `/event/${event.id}`);
        cy.contains("Place Jean Jaurès 93100 Montreuil").should("be.visible");
        cy.get('[aria-label="Informations pratiques"]').should("contain.text", "Repas fourni").and("contain.text", "Parking disponible");
      });
    });
  });

  it("créneaux : ajout, capacité modifiée, fermeture puis réouverture des inscriptions", () => {
    const day = dayAhead(6);
    signIn("nicolas.thomas").then((token) => {
      createEvent(token, {
        name: unique("Créneaux"),
        day,
        publish: true,
        tasks: [{ name: "Montage", category: "Montage et installation", slots: [{ from: "09:00", to: "12:00", capacity: 1 }] }],
      }).then((event) => {
        const first = event.task[0].slots[0];
        cy.navigateInApp(`/event/${event.id}/taches`);

        // Ajout d'un créneau
        taskCard("Montage").contains("button", "Ajouter un créneau").click();
        dialog().should("contain.text", "Nouveau créneau");
        field("Jour").should("have.value", day);
        field("Début").clear().type("14:00");
        field("Fin").clear().type("17:00");
        field("Places").clear().type("3");
        dialog().contains("button", "Enregistrer").click();
        cy.contains("Créneau ajouté.").should("be.visible");
        slotRows("Montage").should("have.length", 2);

        // Capacité du premier créneau
        slotRows("Montage").eq(0).contains("button", "Modifier").click();
        field("Places").clear().type("2");
        dialog().contains("button", "Enregistrer").click();
        cy.contains("Créneau modifié.").should("be.visible");
        taskCard("Montage").should("contain.text", "0 / 5");

        // Fermeture : candidature refusée par l'API, état visible
        slotRows("Montage").eq(0).contains("button", "Fermer").click();
        cy.contains("Créneau fermé.").should("be.visible");
        slotRows("Montage").eq(0).should("contain.text", "Fermé").and("contain.text", "Rouvrir");
        eventOf(null, event.id).then((pub) => {
          const s = pub.task[0].slots.find((x) => x.id === first.id);
          expect(s?.status).to.eq("closed");
          expect(s?.capacity).to.eq(2);
        });
        tokenOf("adam.perrin").then((vToken) => {
          api(vToken, "POST", `/task-slot/${first.id}/apply`, {}).then((res) => {
            expect(res.status).to.eq(409);
            expect(res.body.code).to.eq("SLOT_CLOSED");
          });

          // Réouverture : la candidature est de nouveau acceptée
          slotRows("Montage").eq(0).contains("button", "Rouvrir").click();
          cy.contains("Créneau rouvert.").should("be.visible");
          slotRows("Montage").eq(0).should("contain.text", "Places disponibles");
          api(vToken, "POST", `/task-slot/${first.id}/apply`, {}).its("status").should("eq", 201);
        });
      });
    });
  });

  it("annulation d'un créneau avec aperçu des conséquences, refus d'annuler le dernier créneau (409 LAST_SLOT)", () => {
    const day = dayAhead(7);
    const reason = "Intervenant indisponible";
    signIn("nicolas.thomas").then((token) => {
      createEvent(token, {
        name: unique("Annulation créneau"),
        day,
        publish: true,
        tasks: [
          {
            name: "Atelier",
            category: "Animation",
            slots: [
              { from: "09:00", to: "12:00", capacity: 2 },
              { from: "14:00", to: "17:00", capacity: 2 },
            ],
          },
        ],
      }).then((event) => {
        const [morning, afternoon] = [...event.task[0].slots].sort((a, b) => a.start.localeCompare(b.start));
        assign(token, "adam.perrin", event.id, morning.id).then((assignment) => {
          cy.navigateInApp(`/event/${event.id}/taches`);

          slotRows("Atelier").eq(0).find('button[aria-label="Annuler le créneau"]').click();
          field("Motif de l'annulation", "textarea").type(reason);
          dialog().contains("button", "Voir les conséquences").click();
          dialog().should("contain.text", "1 engagement sera annulé").and("contain.text", "Bénévoles concernés (1)").and("contain.text", "Adam");
          dialog().contains("button", /^Annuler le créneau$/).click();
          cy.contains("Créneau annulé : 1 engagement annulé, bénévoles informés.").should("be.visible");
          slotRows("Atelier").eq(0).should("contain.text", "Annulé");

          tokenOf("adam.perrin").then((vToken) =>
            mine(vToken).then((m) => {
              const a = m.assignments.find((x) => x.id === assignment.id);
              expect(a?.status).to.eq("cancelled");
              expect(a?.cancel_reason).to.eq(`Créneau annulé : ${reason}`);
            }),
          );

          // Dernier créneau actif : refus dès l'aperçu, rien n'est enregistré
          slotRows("Atelier").eq(1).find('button[aria-label="Annuler le créneau"]').click();
          field("Motif de l'annulation", "textarea").type(reason);
          dialog().contains("button", "Voir les conséquences").click();
          dialog().should("contain.text", "C’est le dernier créneau actif de la tâche « Atelier »");
          dialog().contains("button", /^Annuler le créneau$/).should("not.exist");
          dialog().contains("button", "Fermer").click();
          eventOf(token, event.id).then((detail) => {
            const s = detail.task[0].slots.find((x) => x.id === afternoon.id);
            expect(s?.status).to.eq("open");
            api(token, "POST", `/task-slot/${afternoon.id}/cancel`, { reason, version: s!.version, dryRun: false }).then((res) => {
              expect(res.status).to.eq(409);
              expect(res.body.code).to.eq("LAST_SLOT");
            });
          });
        });
      });
    });
  });
});

describe("Reports et reconfirmations", () => {
  it("nouvel horaire : aperçu des bénévoles concernés, une acceptation, un refus, statuts cohérents des deux côtés", () => {
    const day = dayAhead(8);
    const name = unique("Report");
    const reason = "Ouverture des portes décalée";
    signIn("nicolas.thomas").then((token) => {
      createEvent(token, {
        name,
        day,
        publish: true,
        tasks: [{ name: "Billetterie", category: "Accueil et information", slots: [{ from: "09:00", to: "12:00", capacity: 3 }] }],
      }).then((event) => {
        const slot = event.task[0].slots[0];
        const newStart = parisIso(day, "10:00");
        assign(token, "louise.francois", event.id, slot.id).then((louise) => {
          assign(token, "arthur.chevalier", event.id, slot.id).then((arthur) => {
            cy.navigateInApp(`/event/${event.id}/taches`);
            slotRows("Billetterie").eq(0).contains("button", "Nouvel horaire").click();
            field("Début").clear().type("10:00");
            field("Fin").clear().type("13:00");
            field("Motif du changement", "textarea").type(reason);
            dialog().contains("button", "Voir les conséquences").click();
            dialog()
              .should("contain.text", "Modification importante : 2 bénévoles devront reconfirmer")
              .and("contain.text", "Bénévoles concernés (2)")
              .and("contain.text", "Louise")
              .and("contain.text", "Arthur");
            // Aperçu seulement : rien n'est encore enregistré
            eventOf(token, event.id).its("task.0.slots.0.start").should("eq", slot.start);
            dialog().contains("button", "Confirmer le nouvel horaire").click();
            cy.contains("Nouveaux horaires enregistrés : 2 bénévoles doivent reconfirmer.").should("be.visible");
            cy.contains("En attente de réponse · 2").should("be.visible");
            eventOf(null, event.id).its("task.0.slots.0.start").should("eq", newStart);

            // Arthur refuse : sa participation est annulée
            signIn("arthur.chevalier");
            cy.intercept("POST", "**/reconfirmations/*/refuse").as("refuse");
            cy.navigateInApp("/mes-reconfirmations");
            cy.contains("li", name).within(() => {
              cy.contains("Motif : " + reason).should("be.visible");
              cy.contains("button", "Refuser").click();
            });
            dialog().should("contain.text", "Refuser le nouvel horaire ?");
            field("Message pour l'organisateur (facultatif)", "textarea").type("Indisponible à ce nouvel horaire.");
            dialog().contains("button", "Refuser l'horaire").click();
            cy.wait("@refuse").its("response.statusCode").should("be.oneOf", [200, 201]);
            // Confirmation lisible, une seule fois, alors que la carte quitte « À traiter »
            statusOnce("Refus enregistré : votre participation à ce créneau est annulée");
            cy.contains("li", name).should("not.exist");
            cy.contains("[role=group] button", /^Historique/).click();
            cy.contains("li", name).should("contain.text", "Refusé").and("contain.text", "Vous avez refusé ce nouvel horaire");
            statusOnce("Refus enregistré : votre participation à ce créneau est annulée");
            // Après actualisation : la décision reste dans l'historique
            cy.reload();
            cy.contains("[role=group] button", /^Historique/).click();
            cy.contains("li", name).should("contain.text", "Refusé");
            tokenOf("arthur.chevalier").then((t) =>
              mine(t).then((m) => expect(m.assignments.find((x) => x.id === arthur.id)?.status).to.eq("cancelled")),
            );

            // Louise accepte : sa participation est confirmée au nouvel horaire
            signIn("louise.francois");
            cy.intercept("POST", "**/reconfirmations/*/accept").as("accept");
            cy.navigateInApp("/mes-reconfirmations");
            cy.contains("li", name).contains("button", "Accepter le nouvel horaire").click();
            cy.wait("@accept").its("response.statusCode").should("be.oneOf", [200, 201]);
            tokenOf("louise.francois").then((t) =>
              mine(t).then((m) => {
                const a = m.assignments.find((x) => x.id === louise.id);
                expect(a?.status).to.eq("active");
                expect(a?.slot.start).to.eq(newStart);
              }),
            );
            api(token, "GET", `/event/${event.id}/reconfirmations`).then((res) => {
              expect(res.status).to.eq(200);
              expect(res.body.summary).to.include({ pending: 0, accepted: 1, refused: 1 });
            });
            // Confirmation lisible par la bénévole, une seule fois (la carte quitte « À traiter »)
            statusOnce("Nouvel horaire accepté : votre participation est confirmée.");
            cy.contains("li", name).should("not.exist");
            cy.reload();
            cy.contains("[role=group] button", /^Historique/).click();
            cy.contains("li", name).should("contain.text", "Accepté");

            // Espace organisateur
            signIn("nicolas.thomas");
            cy.navigateInApp(`/event/${event.id}/taches`);
            cy.contains("Accepté · 1").should("be.visible");
            cy.contains("Refusé · 1").should("be.visible");
            taskCard("Billetterie").should("contain.text", "1 / 3");
          });
        });
      });
    });
  });
});

describe("Co-organisation et transfert de la responsabilité principale", () => {
  it("seed : la co-organisatrice et le principal délégué retrouvent leurs événements délégués", () => {
    signIn("alice.mercier").then((token) => {
      api(token, "GET", "/event/managed").then((res) => {
        expect(res.status).to.eq(200);
        const festival = (res.body.events as { id: number; name: string; access: string }[]).find((e) =>
          e.name.startsWith("Festival des Arts de Rue"),
        );
        expect(festival, "événement délégué à Alice").to.be.an("object");
        expect(festival!.access).to.eq("delegate");
        eventOf(token, festival!.id).then((detail) => {
          expect(detail.capabilities).to.include.members(["tasks", "applications"]);
          expect(detail.capabilities).not.to.include("edit");
        });
        api(token, "PATCH", `/event/${festival!.id}`, { description: "Tentative de modification" }).its("status").should("eq", 403);
        cy.navigateInApp("/mes-evenements");
        cy.contains("article", festival!.name).within(() => {
          cy.contains("Délégué").should("be.visible");
          cy.contains("a", "Modifier").should("not.exist");
        });
      });
    });
  });

  it("co-organisateur : désignation, droits permis et refusés, rôle conservé après désistement, retrait", () => {
    const day = dayAhead(9);
    const name = unique("Co-organisation");
    signIn("nicolas.thomas").then((token) => {
      createEvent(token, {
        name,
        day,
        publish: true,
        tasks: [{ name: "Signalétique", category: "Logistique", slots: [{ from: "09:00", to: "12:00", capacity: 2 }] }],
      }).then((event) => {
        assign(token, "lina.robin", event.id, event.task[0].slots[0].id).then((assignment) => {
          cy.navigateInApp(`/event/${event.id}`);
          const panel = () => cy.get('section[aria-label="Responsabilités de l\'événement"]');
          panel().contains("Aucun co-organisateur.").should("be.visible");
          panel()
            .find("select")
            .first()
            .find("option")
            .contains("Lina R. — bénévole affecté")
            .then((option) => panel().find("select").first().select(option.val() as string));
          panel().contains("button", "Désigner").click();
          panel().should("contain.text", "Co-organisateur désigné.");
          panel().contains("li", "Lina R.").should("contain.text", "Co-organisateur");

          // Droits du co-organisateur sur CET événement
          tokenOf("lina.robin").then((lToken) => {
            eventOf(lToken, event.id).then((d) => {
              expect(d.capabilities).to.include.members(["tasks", "applications", "attendance", "reviews"]);
              expect(d.capabilities).not.to.include.members(["edit"]);
            });
            api(lToken, "GET", `/event/${event.id}/applications`).its("status").should("eq", 200);
            api(lToken, "PATCH", `/event/${event.id}`, { description: "Modification refusée" }).its("status").should("eq", 403);
            api(lToken, "POST", `/event/${event.id}/cancel`, { reason: "Annulation refusée" }).its("status").should("eq", 403);
            coOrganizers(token, event.id).then((c) =>
              api(lToken, "POST", `/event/${event.id}/co-organizers`, { userId: c.principal!.userId }).its("status").should("eq", 403),
            );

            signIn("lina.robin");
            cy.navigateInApp("/mes-evenements");
            cy.contains("article", name).within(() => {
              cy.contains("Délégué").should("be.visible");
              cy.contains("a", "Modifier").should("not.exist");
            });
            cy.navigateInApp(`/event/${event.id}/taches`);
            cy.contains("button", "Ajouter une tâche").should("be.visible");
            cy.navigateInApp(`/event/${event.id}/edit`);
            cy.contains("Vous ne gérez pas l'association de cet événement : modification impossible.").should("be.visible");

            // Désistement : l'affectation est perdue, la délégation reste
            api(lToken, "POST", `/assignments/${assignment.id}/withdraw`, {}).its("status").should("be.oneOf", [200, 201]);
            mine(lToken).then((m) => expect(m.assignments.find((x) => x.id === assignment.id)?.status).to.eq("cancelled"));
            api(lToken, "GET", `/event/${event.id}/applications`).its("status").should("eq", 200);
            api(lToken, "GET", "/event/managed").then((res) => {
              const row = (res.body.events as { id: number; access: string }[]).find((e) => e.id === event.id);
              expect(row?.access, "délégation conservée").to.eq("delegate");
            });

            // Retrait par l'organisateur principal
            signIn("nicolas.thomas");
            cy.navigateInApp(`/event/${event.id}`);
            panel().find('button[aria-label="Retirer Lina R. des co-organisateurs"]').click();
            dialog().should("contain.text", "Retirer ce co-organisateur ?");
            dialog().find("textarea").type("Fin de la mission de coordination.");
            dialog().contains("button", /^Retirer$/).click();
            panel().should("contain.text", "Co-organisateur retiré.").and("contain.text", "Aucun co-organisateur.");
            api(lToken, "GET", `/event/${event.id}/applications`).its("status").should("eq", 403);
            api(lToken, "GET", "/event/managed").then((res) => {
              expect((res.body.events as { id: number }[]).map((e) => e.id)).not.to.include(event.id);
            });
          });
        });
      });
    });
  });

  it("transfert de la responsabilité principale : demande, acceptation par un membre, nouveaux droits", () => {
    const day = dayAhead(10);
    const name = unique("Transfert");
    signIn("nicolas.thomas").then((token) => {
      createEvent(token, {
        name,
        day,
        publish: true,
        tasks: [{ name: "Régie", category: "Logistique", slots: [{ from: "09:00", to: "12:00", capacity: 1 }] }],
      }).then((event) => {
        coOrganizers(token, event.id).then((c) => {
          expect(c.principal?.firstName).to.eq("Nicolas");
          expect(c.canTransfer).to.eq(true);
        });
        cy.navigateInApp(`/event/${event.id}`);
        const panel = () => cy.get('section[aria-label="Responsabilités de l\'événement"]');
        panel().contains("button", "Transférer la responsabilité principale").click();
        dialog().find("select").find("option").contains(/^Louis R\.$/).then((option) => dialog().find("select").select(option.val() as string));
        dialog().contains("button", "Envoyer la demande").click();
        panel().should("contain.text", "Demande de transfert envoyée. Elle prend effet si la personne l'accepte.");
        panel().contains("button", "Transférer la responsabilité principale").should("be.disabled");
        coOrganizers(token, event.id).its("principal.firstName").should("eq", "Nicolas");

        // Acceptation par Louis Roux depuis « Mes événements »
        signIn("louis.roux").then((louisToken) => {
          cy.navigateInApp("/mes-evenements");
          cy.contains("#transferts > div", `« ${name} »`).contains("button", "Accepter").click();
          dialog().should("contain.text", "Accepter la responsabilité principale ?").contains("button", "Accepter").click();
          cy.contains("Vous êtes désormais organisateur principal de cet événement.").should("be.visible");

          coOrganizers(louisToken, event.id).then((c) => {
            expect(c.principal?.firstName).to.eq("Louis");
            expect(c.canTransfer).to.eq(true);
            expect(c.canManage).to.eq(true);
          });
          coOrganizers(token, event.id).then((c) => {
            expect(c.principal?.firstName).to.eq("Louis");
            expect(c.canTransfer, "ancien principal : plus de fonction réservée").to.eq(false);
          });
          // L'ancien principal reste membre de l'association : modification toujours permise
          eventOf(token, event.id).its("capabilities").should("include", "edit");
          api(token, "GET", `/event/${event.id}/principal-transfers`).then((res) => {
            expect(res.status).to.eq(200);
            expect((res.body.transfers as { status: string }[]).map((t) => t.status)).to.include("accepted");
          });
        });
      });
    });
  });
});
