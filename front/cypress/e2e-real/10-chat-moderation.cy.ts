/// <reference types="cypress" />
// R4 : un événement dédié par scénario, créé via les API réelles avec des comptes de la seed.
// Le client Socket.IO observateur impose le transport WebSocket. Cypress ne remplace aucune réponse.
import { io, type Socket } from "socket.io-client";
import type {
  AdminReport, ChatAttachment, ChatMessage, ChatRoomDetail, CoOrganizersResponse,
  CursorPage, MyDecision, MyReport, ParticipantsResponse, TeamReport,
} from "../../src/interfaces/Chat";
import { API } from "../support/e2e-real";

const principal = "nicolas.thomas";
const volunteer = "zoe.guerin";
const coOrganizer = "lina.robin";
const secondVolunteer = "arthur.chevalier";
const outsider = "lucas.david";
const association = "Festival des Arts de Rue de Montreuil";
const day = 86_400_000;
const tokens = new Map<string, string>();
const sockets: Socket[] = [];

const mailOf = (actor: string) => `${actor}@recette.benevolink.test`;

const api = <T>(token: string, method: string, path: string, body?: object) =>
  cy.request<T>({
    method, url: `${API}${path}`, body,
    headers: { Authorization: `Bearer ${token}` }, failOnStatusCode: false,
  });

const read = <T>(token: string, path: string): Cypress.Chainable<T> =>
  api<T>(token, "GET", path).then(({ status, body }) => {
    expect(status, `GET ${path}`).to.eq(200);
    return cy.wrap<T>(body, { log: false });
  });

const loginApi = (actor: string, password: string, attempts: number): Cypress.Chainable<string> =>
  cy.request<{ accessToken: string }>({
    method: "POST", url: `${API}/auth/login`, body: { mail: mailOf(actor), password },
    failOnStatusCode: false, log: false,
  }).then(({ status, body, headers }) => {
    if (status === 429 && attempts > 1) {
      // Même protocole que loginUi : respecter Retry-After de l'API partagée.
      const seconds = Number(headers["retry-after"] ?? 60);
      return cy.wait(seconds * 1000 + 500).then(() => loginApi(actor, password, attempts - 1));
    }
    expect(status, `connexion de ${actor}`).to.be.oneOf([200, 201]);
    expect(body.accessToken, "jeton d’accès réel").to.be.a("string");
    tokens.set(actor, body.accessToken);
    return cy.wrap(body.accessToken, { log: false });
  });

const tokenOf = (actor: string): Cypress.Chainable<string> =>
  cy.then(() => {
    const cached = tokens.get(actor);
    if (cached) return cy.wrap(cached, { log: false });
    return cy.env<{ SEED_PASSWORD: string }>(["SEED_PASSWORD"], { log: false }).then(({ SEED_PASSWORD }) => {
      expect(SEED_PASSWORD, "mot de passe de démonstration configuré").to.be.a("string").and.have.length.greaterThan(0);
      return loginApi(actor, SEED_PASSWORD, 3);
    });
  });

const roomPath = (id: number) => `/chat/rooms/${id}`;
const messagePath = (id: number) => `/chat/messages/${id}`;
const conversation = (id: number) => `/mes-conversations/${id}`;
const room = (token: string, id: number) => read<ChatRoomDetail>(token, roomPath(id));
const composer = () => cy.get('textarea[placeholder^="Écrire un message"]');
const messageItem = (id: number) => cy.get(`#message-${id}`);
const dialog = () => cy.get("[role=dialog]").last();

const signInUi = (actor: string) => {
  cy.clearAllCookies();
  cy.clearAllLocalStorage();
  cy.clearAllSessionStorage();
  cy.loginUi(mailOf(actor));
};

const openChat = (actor: string, id: number) => {
  signInUi(actor);
  cy.navigateInApp(conversation(id));
};

interface Fixture { eventId: number; roomId: number; slotId: number; title: string; owner: string }

const createRoom = (label: string): Cypress.Chainable<Fixture> =>
  tokenOf(principal).then((owner) =>
    read<{
      organizations: { id: number; name: string }[];
      events: { name: string | null; end: string }[];
    }>(owner, "/event/managed").then(({ organizations, events }) => {
      const org = organizations.find(({ name }) => name === association);
      assert.exists(org, "association de recette gérée par Nicolas");
      const title = `R4 ${label} ${crypto.randomUUID().slice(0, 8)}`;
      // Jours distincts au-delà de la seed, de R2 et des précédents événements R4.
      const ends = events.filter(({ name }) => name?.startsWith("R4 ")).map(({ end }) => Date.parse(end));
      const start = new Date(Math.max(Date.now() + 420 * day, ...ends) + day);
      start.setUTCHours(9, 0, 0, 0);
      const time = (hours: number) => new Date(start.getTime() + hours * 3_600_000).toISOString();
      return api<{ id: number; code?: string }>(owner, "POST", "/event", {
        name: title, organization_id: org!.id, description: "Événement dédié à la recette de la messagerie.",
        address: { num: "10", street: "Rue de Paris", city: "Montreuil", postal_code: "93100", country: "France" },
        StartDate: time(0), EndDate: time(4), Domain: [],
      }).then(({ status, body }) => {
        expect(status, `événement R4 créé (${body.code ?? "sans code d’erreur"})`).to.eq(201);
        const eventId = body.id;
        api(owner, "POST", `/event/${eventId}/tasks`, {
          name: "Accueil", description: "Accueil des participants.", type: "during", category: "Logistique",
          slots: [{ start: time(1), end: time(2), capacity: 4 }],
        }).its("status").should("eq", 201);
        api(owner, "POST", `/event/${eventId}/publish`).its("status").should("be.oneOf", [200, 201]);
        return read<{ task: { slots: { id: number }[] }[] }>(owner, `/event/${eventId}`).then(({ task }) =>
          read<ChatRoomDetail>(owner, `/event/${eventId}/chat`).then(({ id, state }) => {
            expect(state, "salon publié ouvert").to.eq("open");
            return { eventId, roomId: id, slotId: task[0].slots[0].id, title, owner };
          }),
        );
      });
    }),
  );

const apply = (f: Fixture, token: string) =>
  api<{ id: number; state: string }>(token, "POST", `/task-slot/${f.slotId}/apply`, {}).then(({ status, body }) => {
    expect(status, "candidature créée").to.eq(201);
    expect(body.state).to.eq("in_progress");
    return body.id;
  });

const accept = (f: Fixture, applicationId: number) =>
  api(f.owner, "POST", `/applications/${applicationId}/decision`, { decision: "accept" }).its("status").should("be.oneOf", [200, 201]);

const assign = (f: Fixture, actor: string): Cypress.Chainable<string> =>
  tokenOf(actor).then((token) => apply(f, token).then((id) => accept(f, id).then(() => cy.wrap(token, { log: false }))));

const designate = (f: Fixture) =>
  assign(f, coOrganizer).then((token) =>
    read<CoOrganizersResponse>(f.owner, `/event/${f.eventId}/co-organizers`).then(({ eligible }) => {
      const candidate = eligible?.find((person) => person.firstName === "Lina" && person.kind === "volunteer");
      assert.exists(candidate, "Lina est une bénévole affectée éligible");
      return api(f.owner, "POST", `/event/${f.eventId}/co-organizers`, { userId: candidate!.userId })
        .its("status").should("be.oneOf", [200, 201]).then(() => cy.wrap(token, { log: false }));
    }),
  );

const send = (token: string, id: number, body: string, params: object = {}) =>
  api<ChatMessage>(token, "POST", `${roomPath(id)}/messages`, { body, clientId: crypto.randomUUID(), ...params })
    .then(({ status, body: message }) => {
      expect(status, "message créé par l’API réelle").to.eq(201);
      return message;
    });

interface Note { kind: string; resource_id: number | null; event_id: number | null; read_at: string | null }
const notifications = (token: string) => read<{ items: Note[] }>(token, "/notifications?limit=50").its("items");

interface RoomAck { ok: boolean; state?: string; code?: string }
interface WireMessage { event: string; message: ChatMessage }

const subscribe = (token: string, roomId: number, inbox: WireMessage[] = []): Cypress.Chainable<RoomAck> =>
  cy.then({ timeout: 12_000 }, () => new Cypress.Promise<RoomAck>((resolve, reject) => {
    const socket = io(`${API}/chat`, {
      path: "/socket.io", transports: ["websocket"], auth: { token }, autoConnect: false, reconnection: false,
    });
    sockets.push(socket);
    const timer = setTimeout(() => reject(new Error("Le serveur n’a pas confirmé le WebSocket du salon.")), 10_000);
    socket.on("message:new", (message: ChatMessage) => inbox.push({ event: "message:new", message }));
    socket.on("message:updated", (message: ChatMessage) => inbox.push({ event: "message:updated", message }));
    socket.once("connect_error", (error) => { clearTimeout(timer); reject(error); });
    socket.once("ready", () => {
      socket.timeout(5_000).emit("room:subscribe", { roomId }, (error: Error | null, ack: RoomAck) => {
        clearTimeout(timer);
        if (error) { reject(error); return; }
        if (socket.io.engine.transport.name !== "websocket") { reject(new Error("Transport inattendu")); return; }
        resolve(ack);
      });
    });
    socket.connect();
  }));

const received = (inbox: WireMessage[], event: string, matching: (message: ChatMessage) => boolean) =>
  cy.wrap(inbox, { timeout: 8_000, log: false }).should((messages) =>
    expect(messages.some((m) => m.event === event && matching(m.message)), `événement WebSocket ${event}`).to.eq(true),
  );

const scan = (token: string, id: number, deadline = Date.now() + 60_000): Cypress.Chainable<ChatAttachment> =>
  read<ChatAttachment>(token, `/chat/attachments/${id}`).then((file) => {
    if (file.status === "scanning") {
      if (Date.now() >= deadline) throw new Error("ClamAV : pièce jointe encore en analyse après 60 s");
      return cy.wait(1_000, { log: false }).then(() => scan(token, id, deadline));
    }
    expect(file.status, "verdict de l’analyse réelle").to.eq("available");
    return cy.wrap(file, { log: false });
  });

describe("Messagerie et modération d’un événement", () => {
  afterEach(() => {
    sockets.splice(0).forEach((socket) => socket.disconnect());
  });

  it("diffuse sur WebSocket l’envoi, la réaction, la modification et la suppression du message de son auteur", () => {
    createRoom("messages").then((f) => assign(f, volunteer).then((reader) => {
      const inbox: WireMessage[] = [];
      const before = "Rendez-vous à l’entrée principale.";
      const after = "Rendez-vous à l’entrée du parc.";
      openChat(principal, f.roomId);
      composer().should("be.enabled");
      subscribe(reader, f.roomId, inbox).should("deep.include", { ok: true, state: "open" });
      cy.intercept("POST", `**${roomPath(f.roomId)}/messages`).as("messageSent");
      composer().type(before);
      cy.contains("button", /^Envoyer$/).click();
      cy.wait<unknown, ChatMessage>("@messageSent").then(({ response }) => {
        expect(response?.statusCode).to.eq(201);
        const id = response!.body.id;
        received(inbox, "message:new", (m) => m.id === id && m.body === before);
        messageItem(id).should("contain", before);
        api(reader, "POST", `${messagePath(id)}/reactions`, { emoji: "👍", active: true })
          .its("status").should("be.oneOf", [200, 201]);
        received(inbox, "message:updated", (m) => m.id === id && m.reactions.some((r) => r.emoji === "👍" && r.count === 1));
        messageItem(id).find('[aria-label="👍, 1 réaction"]').should("be.visible");
        messageItem(id).find('button[aria-label="Modifier"]').click();
        messageItem(id).find("textarea").clear().type(after);
        messageItem(id).contains("button", /^Enregistrer$/).click();
        received(inbox, "message:updated", (m) => m.id === id && m.body === after && !!m.editedAt);
        messageItem(id).should("contain", after).and("not.contain", before);
        messageItem(id).find('button[aria-label="Supprimer"]').click();
        dialog().contains("button", /^Supprimer$/).click();
        received(inbox, "message:updated", (m) => m.id === id && m.status === "deleted" && m.body === null);
        messageItem(id).should("contain", "Message supprimé").and("not.contain", after);
      });
    }));
  });

  it("diffuse les mentions, annonces et épinglages du co-organisateur et notifie le bénévole", () => {
    createRoom("communication").then((f) => designate(f).then((team) => assign(f, volunteer).then((reader) => {
      const notice = "Briefing avant l’ouverture";
      return read<ParticipantsResponse>(team, `${roomPath(f.roomId)}/participants`).then(({ participants }) => {
        const recipient = participants.find((p) => p.firstName === "Zoé");
        assert.exists(recipient, "destinataire participant au salon");
        send(team, f.roomId, "Merci de confirmer les horaires.", { mentions: { users: [recipient!.userId] } }).then((mention) => {
          expect(mention.mentions.users.map(({ userId }) => userId)).to.deep.eq([recipient!.userId]);
          api<ChatMessage>(team, "POST", `${roomPath(f.roomId)}/announcements`, {
            clientId: crypto.randomUUID(), title: notice, body: "Retrouvons-nous au point d’accueil.", requiresAck: true,
          }).then(({ status, body: announcement }) => {
            expect(status).to.eq(201);
            api(team, "POST", `${messagePath(mention.id)}/pin`).its("status").should("be.oneOf", [200, 201]);
            notifications(reader).then((items) => {
              const related = items.filter((n) => n.event_id === f.eventId);
              expect(related.filter((n) => n.kind === "chat_mention" && n.resource_id === mention.id)).to.have.length(1);
              expect(related.some((n) => n.kind === "chat_announcement" && n.resource_id === announcement.id)).to.eq(true);
              expect(related.some((n) => n.kind === "chat_pinned" && n.resource_id === mention.id)).to.eq(true);
            });
            openChat(volunteer, f.roomId);
            messageItem(announcement.id).should("contain", notice);
            cy.intercept("POST", `**${messagePath(announcement.id)}/ack`).as("announcementAck");
            messageItem(announcement.id).contains("button", "J'ai lu").click();
            cy.wait("@announcementAck").its("response.body.ackedByMe").should("eq", true);
            composer().type("@");
            cy.get('[role="listbox"][aria-label="Mentionner"]').should("be.visible");
            composer().type("{downarrow}");
            composer().should("have.attr", "aria-activedescendant").then((id) => {
              cy.get(`[id="${id}"][role="option"][aria-selected="true"]`).should("be.visible");
            });
            composer().type("{esc}").should("have.focus");
            cy.get('[role="listbox"][aria-label="Mentionner"]').should("not.exist");
            cy.contains("button", /^Épinglés/).click();
            dialog().should("contain", "Merci de confirmer les horaires.");
          });
        });
      });
    })));
  });

  it("sépare les droits du principal, du co-organisateur, du bénévole affecté et du candidat", () => {
    createRoom("permissions").then((f) => designate(f).then((team) => tokenOf(volunteer).then((candidate) =>
      apply(f, candidate).then((applicationId) => {
        api(candidate, "GET", roomPath(f.roomId)).its("status").should("eq", 404);
        subscribe(candidate, f.roomId).should("deep.eq", { ok: false, code: "CHAT_ROOM_NOT_FOUND" });
        accept(f, applicationId);
        room(f.owner, f.roomId).should("include", { role: "principal" }).its("permissions.manageCoOrganizers").should("eq", true);
        room(team, f.roomId).should("include", { role: "co_organizer" }).its("permissions").should("include", {
          write: true, announce: true, moderate: true, manageCoOrganizers: false,
        });
        room(candidate, f.roomId).should("include", { role: "volunteer" }).its("permissions").should("include", {
          read: true, write: true, announce: false, moderate: false,
        });
        api(candidate, "POST", `${roomPath(f.roomId)}/announcements`, {
          clientId: crypto.randomUUID(), title: "Annonce interdite", body: "Vérification des droits.",
        }).its("status").should("eq", 403);
        api(team, "POST", `/event/${f.eventId}/cancel`, { reason: "Annulation interdite au délégataire." }).its("status").should("eq", 403);
        subscribe(candidate, f.roomId).should("deep.include", { ok: true, state: "open" });
      }),
    )));
  });

  it("fait analyser un PDF sain, le partage et réserve le téléchargement aux participants", () => {
    createRoom("fichier").then((f) => assign(f, volunteer).then((reader) => {
      const file = "e2e-justificatif.pdf";
      openChat(principal, f.roomId);
      cy.get('button[aria-label="Joindre des fichiers"]').should("be.enabled");
      cy.checkA11y("conversation et champ de message");
      cy.intercept("POST", `**${roomPath(f.roomId)}/attachments`).as("upload");
      cy.get('input[type="file"]').selectFile(`cypress/fixtures/${file}`, { force: true });
      cy.wait<unknown, ChatAttachment>("@upload").then(({ response }) => {
        expect(response?.statusCode).to.eq(201);
        expect(response?.body.status).to.eq("scanning");
        const id = response!.body.id;
        scan(f.owner, id);
        cy.intercept("POST", `**${roomPath(f.roomId)}/messages`).as("share");
        cy.contains("button", /^Envoyer$/).should("be.enabled").click();
        cy.wait<unknown, ChatMessage>("@share").then(({ response: share }) => {
          expect(share?.statusCode).to.eq(201);
          expect(share?.body.attachments?.some((attachment) => attachment.id === id && attachment.status === "available")).to.eq(true);
          messageItem(share!.body.id).contains(file).should("be.visible");
          messageItem(share!.body.id).find(`button[aria-label="Aperçu de ${file}"]`).click();
          dialog().should("contain.text", file)
            .find(`iframe[title="Aperçu du PDF ${file}"]`).should("be.visible")
            .then(($iframe) => {
              const url = $iframe.prop("src") as string;
              cy.request({ url, log: false, failOnStatusCode: false }).then(({ status, headers }) => {
                expect(status, "aperçu autorisé").to.eq(200);
                expect(headers["content-type"]).to.contain("application/pdf");
                expect(headers["content-disposition"]).to.match(/^inline\b/);
              });
            });
          dialog().contains("button", /^Fermer$/).click();
          cy.get("[role=dialog]").should("not.exist");
        });
        cy.readFile(`cypress/fixtures/${file}`, "binary").then((bytes) =>
          cy.request<string>({
            url: `${API}/chat/attachments/${id}/content`, encoding: "binary",
            headers: { Authorization: `Bearer ${reader}` },
          }).then(({ status, body, headers }) => {
            expect(status).to.eq(200);
            expect(headers["content-type"]).to.contain("application/pdf");
            expect(body, "PDF téléchargé par un autre participant").to.eq(bytes);
          }),
        );
        tokenOf(outsider).then((token) =>
          api<{ code: string }>(token, "GET", `/chat/attachments/${id}/content`).then(({ status, body }) => {
            expect(status).to.eq(404);
            expect(body.code).to.eq("CHAT_ATTACHMENT_NOT_FOUND");
          }),
        );
      });
    }));
  });

  it("retire un message après signalement à l’équipe et transmet le recours de son auteur à l’administration", () => {
    createRoom("modération").then((f) => assign(f, volunteer).then((reporter) => assign(f, secondVolunteer).then((author) =>
      send(author, f.roomId, "Publicité fictive hors sujet pour la recette.").then((message) => {
        openChat(volunteer, f.roomId);
        messageItem(message.id).find('button[aria-label="Signaler"]').click();
        dialog().find('input[value="spam"]').check();
        cy.intercept("POST", "**/chat/reports").as("report");
        dialog().contains("button", "Envoyer le signalement").click();
        cy.wait<unknown, { id: number; route: string }>("@report").then(({ response }) => {
          expect(response?.statusCode).to.eq(201);
          expect(response?.body.route).to.eq("team");
          const reportId = response!.body.id;
          dialog().should("contain", "transmis à l'équipe");
          dialog().contains("button", "Fermer").click();

          const note = "Le message publicitaire hors sujet est retiré.";
          const route = `/chat/reports/${reportId}/decision`;
          api<TeamReport>(f.owner, "POST", route, { decision: "upheld", note, remove: true }).then(({ status, body }) => {
            expect(status).to.be.oneOf([200, 201]);
            expect(body).to.include({ status: "upheld", decisionNote: note });
            expect(body.target.message?.available).to.eq(false);
          });
          messageItem(message.id).should("contain", "Message retiré par la modération").and("not.contain", message.body!);
          read<CursorPage<MyReport>>(reporter, "/chat/reports/mine").its("items").should((items) => {
            expect(items.find((r) => r.id === reportId)).to.include({ status: "upheld", decisionNote: note });
          });

          read<CursorPage<MyDecision>>(author, "/chat/moderation/mine").then(({ items }) => {
            const decision = items.find((item) => item.event.id === f.eventId && item.contestable);
            assert.exists(decision, "décision contestable par l’auteur");
            api<{ id: number; route: string; status: string }>(author, "POST", "/chat/reports", {
              roomId: 0, targetType: "moderation", moderationId: decision!.id, reason: "abuse_of_power",
              details: "Merci de réexaminer cette décision de recette.",
            }).then(({ status, body }) => {
              expect(status).to.eq(201);
              expect(body).to.include({ route: "admin", status: "open" });
              tokenOf("admin.recette").then((admin) =>
                read<AdminReport>(admin, `/admin/chat-reports/${body.id}`).should("include", { routeReason: "contest", status: "open" }),
              );
            });
          });
        });
      }),
    )));
  });

  it("conserve les non-lus en silencieux et passe en lecture seule dès l’annulation", () => {
    createRoom("lecture").then((f) => assign(f, volunteer).then((reader) => {
      api(reader, "POST", `${roomPath(f.roomId)}/mute`, { muted: true })
        .its("body.muted").should("eq", true);
      send(f.owner, f.roomId, "Ce message reste non lu même en silencieux.").then((message) => {
        room(reader, f.roomId).should("include", { muted: true, unread: 1 });
        notifications(reader).should((items) => {
          expect(items.filter((n) => n.event_id === f.eventId && n.kind === "chat_messages")).to.have.length(0);
        });
        signInUi(volunteer);
        cy.navigateInApp("/mes-conversations");
        cy.contains("button", "Non lues").click();
        cy.get(`a[href="${conversation(f.roomId)}"]`).should("contain", f.title).within(() => {
          cy.get('[aria-label="1 message non lu"]').should("be.visible");
          cy.contains("Notifications en silencieux").should("exist");
        });
        cy.get(`a[href="${conversation(f.roomId)}"]`).click();
        messageItem(message.id).should("contain", message.body!);
        // Confirmer la persistance de la lecture dans la réponse du serveur.
        api(reader, "POST", `${roomPath(f.roomId)}/read-all`).its("body.unread").should("eq", 0);
        room(reader, f.roomId).its("unread").should("eq", 0);

        api(f.owner, "POST", `/event/${f.eventId}/cancel`, { reason: "Annulation de l’événement fictif de recette." })
          .its("status").should("be.oneOf", [200, 201]);
        room(reader, f.roomId).should("include", { state: "read_only" }).its("permissions").should("include", { read: true, write: false });
        api<{ code: string }>(reader, "POST", `${roomPath(f.roomId)}/messages`, {
          clientId: crypto.randomUUID(), body: "Écriture refusée après annulation.",
        }).then(({ status, body }) => {
          expect(status).to.eq(403);
          expect(body.code).to.eq("CHAT_READ_ONLY");
        });
        cy.reload();
        cy.contains("Conversation en lecture seule").should("be.visible");
        composer().should("not.exist");
        messageItem(message.id).should("contain", message.body!);
      });
    }));
  });
});
