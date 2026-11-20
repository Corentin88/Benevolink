/// <reference types="cypress" />

// Lots 7h-7j (modération du chat) — tests de RENDU à API simulées (cy.intercept) : ils vérifient
// l'affichage, les formulaires et les requêtes émises à partir de réponses figées. Ce ne sont PAS
// des tests de bout en bout : les droits et règles réels sont couverts par les tests d'intégration du back.

const APP = "http://localhost:5173";

function session(role: "volunteer" | "admin", id = 1) {
  // Toute autre requête API : liste vide (évite les redirections 404 de l'intercepteur Axios)
  cy.intercept({ url: "**", resourceType: "xhr" }, { statusCode: 200, body: [] });
  cy.intercept("GET", "**/auth/refresh-token", { statusCode: 200, body: { accessToken: `token-${role}`, user: { id, role } } });
  cy.intercept("GET", "**/notifications/unread-count", { statusCode: 200, body: { count: 0 } });
  cy.intercept("GET", "**/chat/unread-count", { statusCode: 200, body: { total: 0, rooms: 0 } });
  cy.intercept("GET", "**/account", { body: { id, isOrganizer: true } });
}

const identity = (userId: number, firstName: string) => ({ userId, firstName, lastInitial: "D", photo: null });
const PERMISSIONS = {
  read: true, write: true, report: true, announce: true, pin: true, mentionGroups: true,
  moderate: true, manageCoOrganizers: false, transferPrincipal: false, viewParticipants: true, exclude: false,
};
const room = (over: object = {}) => ({
  id: 5, eventId: 9,
  event: { name: "Fête du village", status: "published", start: "2030-01-01T09:00:00Z", end: "2030-01-01T18:00:00Z" },
  organization: { id: 2, name: "Asso Test" }, state: "open", effectiveEndAt: null, readOnlyAt: null, expiresAt: null,
  organizationActive: true, role: "manager", permissions: PERMISSIONS, unread: 0, muted: false,
  lastReadMessageId: 0, pinnedCount: 0, ...over,
});
const message = (id: number, over: object = {}) => ({
  id, roomId: 5, clientId: null, kind: "message", status: "active", title: null, body: `Texte du message ${id}`,
  author: identity(20, "Paul"), authorId: 20, authorRole: "volunteer", createdAt: "2030-01-01T10:00:00Z", editedAt: null,
  editableUntil: "2030-01-01T10:30:00Z", version: 1, replyTo: null, mentions: { users: [], tasks: [], all: false },
  reactions: [], pinned: false, requiresAck: false, attachmentCount: 0, attachments: [], mine: false, ...over,
});

function openRoom(messages: object[], roomOver: object = {}) {
  cy.intercept("GET", /\/chat\/rooms\?/, { body: { items: [], nextCursor: null, total: 0, totalUnread: 0 } });
  cy.intercept("GET", /\/chat\/rooms\/5$/, { body: room(roomOver) });
  cy.intercept("GET", /\/chat\/rooms\/5\/messages/, {
    body: { items: messages, hasMoreBefore: false, hasMoreAfter: false, lastReadMessageId: 99 },
  });
  cy.intercept("GET", /\/chat\/rooms\/5\/reports/, { body: { items: [], nextCursor: null, openCount: 2 } });
  cy.intercept("POST", /\/chat\/rooms\/5\/read/, { body: { roomId: 5, unread: 0 } });
  cy.intercept("GET", /\/chat\/rooms\/5\/attachments\/quota/, {
    body: { role: "team", canUpload: true, fileMax: 10485760, filesPerMessage: 5, perDay: 52428800, perEvent: 104857600, usedDay: 0, usedEvent: 0, eventTotal: 262144000, eventUsed: 0, formats: ["jpeg", "png", "webp", "pdf"] },
  });
}

describe("Conversation : signaler et retirer (rendu, API simulées)", () => {
  it("signaler un message : motif obligatoire, identité protégée, envoi vers l'équipe puis l'administration", () => {
    session("volunteer");
    openRoom([message(1)], { role: "volunteer", permissions: { ...PERMISSIONS, moderate: false } });
    cy.intercept("POST", "**/chat/reports", { statusCode: 201, body: { id: 3, route: "admin", status: "open" } }).as("report");
    cy.viewport(375, 800);
    cy.visit(`${APP}/mes-conversations/5`);
    cy.get('[aria-label="Retirer"]').should("not.exist");
    cy.get('[aria-label="Signaler"]').first().click();
    cy.contains("Votre identité n'est jamais communiquée à la personne signalée.").should("be.visible");
    cy.contains("button", "Envoyer le signalement").should("be.disabled");
    cy.contains("label", "Menace ou violence").click();
    cy.contains("label", "Transmettre directement à l'administration").click();
    cy.contains("button", "Envoyer le signalement").click();
    cy.wait("@report").its("request.body").should("deep.include", {
      roomId: 5, targetType: "message", messageId: 1, reason: "threat", toAdmin: true,
    });
    cy.contains("transmis à l'administration").should("be.visible");
  });

  it("retirer un message : motif obligatoire (3 caractères), message remplacé, pas de bouton sur ses propres messages", () => {
    session("volunteer");
    openRoom([message(1, { moderatable: true }), message(2, { mine: true, authorId: 1, moderatable: false, author: identity(1, "Moi") })]);
    cy.intercept("POST", "**/chat/messages/1/remove", (req) => {
      req.reply({ body: message(1, { status: "removed", body: null }) });
    }).as("remove");
    cy.visit(`${APP}/mes-conversations/5`);
    cy.get('[aria-label="Retirer"]').should("have.length", 1).click();
    cy.get('[role="dialog"]').contains("button", /^Retirer$/).as("confirm").should("be.disabled");
    cy.get('[role="dialog"] textarea').type("ab");
    cy.get("@confirm").should("be.disabled");
    cy.get('[role="dialog"] textarea').type("c, propos injurieux");
    cy.get("@confirm").click();
    cy.wait("@remove").its("request.body").should("deep.equal", { reason: "abc, propos injurieux" });
    cy.contains("Message retiré par la modération").should("be.visible");
  });

  it("mise en page à 320 px : aucun débordement horizontal, bouton Signalements avec compteur", () => {
    session("volunteer");
    openRoom([message(1, { moderatable: true })]);
    cy.viewport(320, 640);
    cy.visit(`${APP}/mes-conversations/5`);
    cy.contains("button", "Signalements (2)").should("be.visible");
    cy.document().then((doc) => {
      expect(doc.documentElement.scrollWidth).to.be.at.most(doc.documentElement.clientWidth);
    });
  });

  it("?panneau=signalements ouvre la file d'équipe", () => {
    session("volunteer");
    openRoom([message(1)]);
    cy.intercept("GET", /\/chat\/rooms\/5\/reports\?.*status=open/, {
      body: {
        openCount: 1, nextCursor: null,
        items: [{
          id: 11, targetType: "message", reason: "spam", details: "Publicité", createdAt: "2030-01-01T11:00:00Z", status: "open",
          decidedAt: null, decisionNote: null, canDecide: true,
          target: { user: identity(20, "Paul"), userRole: "volunteer", message: { id: 1, title: null, body: "Achetez !", createdAt: "2030-01-01T10:00:00Z", available: true }, attachment: null },
        }],
      },
    });
    cy.visit(`${APP}/mes-conversations/5?panneau=signalements`);
    cy.contains("Spam ou publicité").should("be.visible");
    cy.contains("Achetez !").should("be.visible");
    cy.contains("Les signalements restent anonymes").should("be.visible");
    cy.contains("button", "Transmettre à l'administration").should("be.visible");
  });
});

describe("Page /moderation (rendu, API simulées)", () => {
  it("décisions me concernant : motif, rôle de l'auteur, exclusion en vigueur, contestation vers l'administration", () => {
    session("volunteer");
    cy.intercept("GET", "**/chat/moderation/mine*", {
      body: {
        nextCursor: null,
        items: [{
          id: 4, kind: "exclusion", reason: "Comportement répété", createdAt: "2030-01-02T09:00:00Z", actorRole: "principal",
          event: { id: 9, name: "Fête du village" }, exclusionActive: true, contestable: true, contestReportId: null,
        }],
      },
    });
    cy.intercept("GET", "**/chat/reports/mine*", { body: { items: [], nextCursor: null } });
    cy.intercept("POST", "**/chat/reports", { statusCode: 201, body: { id: 8, route: "admin", status: "open" } }).as("contest");
    cy.viewport(320, 700);
    cy.visit(`${APP}/moderation?decision=4`);
    cy.contains("Exclusion en vigueur").should("be.visible");
    cy.contains("Comportement répété").should("be.visible");
    cy.contains("l'organisateur principal").should("be.visible");
    cy.document().then((doc) => {
      expect(doc.documentElement.scrollWidth).to.be.at.most(doc.documentElement.clientWidth);
    });
    cy.contains("button", "Contester").click();
    cy.contains("La contestation est examinée par l'administration.").should("exist");
    cy.contains("label", "Autre").click();
    cy.contains("button", "Envoyer le signalement").click();
    cy.wait("@contest").its("request.body").should("deep.include", { roomId: 0, targetType: "moderation", moderationId: 4, reason: "other" });
  });

  it("mes signalements : statut, note de décision, transmission à l'administration si autorisée", () => {
    session("volunteer");
    cy.intercept("GET", "**/chat/moderation/mine*", { body: { items: [], nextCursor: null } });
    cy.intercept("GET", "**/chat/reports/mine*", {
      body: {
        nextCursor: null,
        items: [
          { id: 6, targetType: "message", reason: "harassment", route: "team", status: "open", createdAt: "2030-01-01T10:00:00Z", decidedAt: null, decisionNote: null, event: { id: 9, name: "Fête du village" }, canEscalate: true },
          { id: 7, targetType: "behavior", reason: "spam", route: "admin", status: "upheld", createdAt: "2030-01-01T10:00:00Z", decidedAt: "2030-01-03T10:00:00Z", decisionNote: "Contenu retiré", event: { id: 9, name: "Fête du village" }, canEscalate: false },
        ],
      },
    });
    cy.intercept("POST", "**/chat/reports/6/escalate", { body: { id: 6 } }).as("escalate");
    cy.visit(`${APP}/moderation?tab=signalements&report=7`);
    cy.contains("Contenu retiré").should("be.visible");
    cy.contains("Retenu").should("be.visible");
    cy.contains("button", "Transmettre à l'administration").click();
    cy.get('[role="dialog"]').contains("button", "Transmettre").click();
    cy.wait("@escalate");
  });
});

describe("Administration des signalements du chat (rendu, API simulées)", () => {
  const report = {
    id: 7, targetType: "message", reason: "threat", status: "open", routeReason: "grave", createdAt: "2030-01-01T11:00:00Z",
    decidedAt: null, event: { id: 9, name: "Fête du village" }, details: "Menace claire", decisionNote: null,
    reporter: identity(30, "Alice"), targetUser: { ...identity(20, "Paul"), role: "volunteer", suspended: false },
    evidence: [
      { id: 1, kind: "message", title: null, body: "Je vais vous retrouver", author: identity(20, "Paul"), authorRole: "volunteer", createdAt: "2030-01-01T10:00:00Z", attachment: null },
      { id: 2, kind: "attachment", title: null, body: null, author: identity(20, "Paul"), authorRole: "volunteer", createdAt: "2030-01-01T10:01:00Z", attachment: { name: "capture.png", mime: "image/png", size: 2048 } },
    ],
    context: [{ id: 3, author: identity(30, "Alice"), authorRole: "volunteer", body: "Bonjour", createdAt: "2030-01-01T09:59:00Z" }],
    moderation: null, exclusion: null,
    actions: { remove: true, restore: false, warn: true, liftExclusion: false, suspend: true },
  };

  it("dossier complet puis décision motivée avec suspension confirmée explicitement", () => {
    session("admin", 99);
    cy.intercept("GET", "**/admin/chat-reports/summary", { body: { open: 1 } });
    cy.intercept("GET", /\/admin\/chat-reports\?/, {
      body: { items: [{ id: 7, targetType: "message", reason: "threat", status: "open", routeReason: "grave", createdAt: report.createdAt, decidedAt: null, event: report.event }], total: 1, page: 1, pageSize: 20 },
    });
    cy.intercept("GET", "**/admin/chat-reports/7", { body: report });
    cy.intercept("GET", "**/admin/chat-reports/7/evidence/2/content", { headers: { "content-type": "image/png" }, body: "x" }).as("evidence");
    cy.intercept("POST", "**/admin/chat-reports/7/decision", (req) => {
      req.reply({ body: { ...report, status: "upheld", decisionNote: req.body.note } });
    }).as("decision");
    cy.visit(`${APP}/admin/signalements-chat`);
    cy.contains("Menace ou violence").should("be.visible");
    cy.contains("button", "Ouvrir le dossier").click();
    cy.contains("Je vais vous retrouver").should("exist");
    cy.contains("Menace claire").should("exist");
    cy.contains("Bonjour").should("exist");
    cy.get('[aria-label="Télécharger la preuve capture.png"]').click();
    cy.wait("@evidence");

    cy.contains("label", "Retirer le contenu").should("exist");
    cy.contains("label", "Rétablir le contenu").should("not.exist");
    cy.contains("label", "Lever l'exclusion").should("not.exist");
    cy.contains("button", "Enregistrer la décision").should("be.disabled");
    cy.get('[role="dialog"] textarea').type("Menace avérée");
    cy.contains("label", "Retirer le contenu").click();
    cy.contains("label", "Suspendre le compte").click();
    cy.contains("button", "Enregistrer la décision").click();
    cy.contains("Suspendre ce compte ?").should("exist");
    cy.get('[role="dialog"]').contains("button", "Suspendre le compte").click();
    cy.wait("@decision").its("request.body").should("deep.equal", {
      decision: "upheld", note: "Menace avérée", remove: true, suspend: true,
    });
    cy.contains("Retenu").should("be.visible");
  });
});

describe("Garde par capacité (rendu, API simulées)", () => {
  it("sans la capacité « applications » : message d'accès réservé et aucune requête de gestion", () => {
    session("volunteer");
    cy.intercept("GET", new RegExp("/Event/9$", "i"), { body: { id: 9, event_domain: [], name: "Fête", status: "published", capabilities: ["attendance"], canManage: false } });
    cy.intercept("GET", new RegExp("/event/9/applications", "i"), cy.spy().as("applications"));
    cy.visit(`${APP}/event/9/candidatures`);
    cy.contains("Accès réservé à l'équipe de l'événement.").should("be.visible");
    cy.contains("a", "Retour à l'événement").should("have.attr", "href", "/event/9");
    cy.get("@applications").should("not.have.been.called");
  });

  it("sans la capacité « attendance » : présences refusées", () => {
    session("volunteer");
    cy.intercept("GET", new RegExp("/Event/9$", "i"), { body: { id: 9, event_domain: [], name: "Fête", status: "end", capabilities: ["applications"], canManage: false } });
    cy.visit(`${APP}/event/9/presences`);
    cy.contains("Accès réservé à l'équipe de l'événement.").should("be.visible");
  });
});
