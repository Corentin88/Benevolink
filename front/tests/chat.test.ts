// Règles d'affichage du chat événementiel (lot 7). Lancement : npm run test:unit
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  activeMentionQuery,
  canDeleteMessage,
  canEditMessage,
  displayName,
  dropConfirmed,
  experienceLabel,
  insertMention,
  mentionTokens,
  mergeMessages,
  normalizeIncoming,
  richSegments,
  roleLabel,
  splitLinks,
  toMentionTargets,
  typingLabel,
  unreadSeparatorId,
} from "../src/utils/chat.ts";

const base = {
  roomId: 1,
  clientId: null,
  kind: "message",
  status: "active",
  title: null,
  body: "x",
  author: null,
  authorId: 2,
  authorRole: "volunteer",
  createdAt: "2026-11-19T10:00:00.000Z",
  editedAt: null,
  editableUntil: "2026-11-19T10:15:00.000Z",
  version: 1,
  replyTo: null,
  mentions: { users: [], tasks: [], all: false },
  reactions: [],
  pinned: false,
  requiresAck: false,
  attachmentCount: 0,
};
const msg = (id: number, extra: Record<string, unknown> = {}) => ({ ...base, id, ...extra }) as never as import("../src/interfaces/Chat.ts").ChatMessage;

describe("libellés", () => {
  it("rôles par libellé, identité sans nom complet", () => {
    assert.equal(roleLabel("principal"), "Organisateur principal");
    assert.equal(roleLabel("co_organizer"), "Co-organisateur");
    assert.equal(roleLabel("manager"), "Équipe de l'association");
    assert.equal(roleLabel("volunteer"), "Bénévole");
    assert.equal(displayName({ firstName: "Marie", lastInitial: "D" }), "Marie D.");
    assert.equal(displayName({ firstName: "Marie", lastInitial: "D." }), "Marie D.");
    assert.equal(displayName(null), "Compte supprimé");
  });

  it("nouveau bénévole présenté sans dévalorisation", () => {
    assert.equal(experienceLabel(0), "Nouveau bénévole");
    assert.equal(experienceLabel(1), "1 événement réalisé");
    assert.equal(experienceLabel(4), "4 événements réalisés");
  });
});

describe("liens et mentions", () => {
  it("découpe les liens http(s) sans la ponctuation finale", () => {
    const segments = splitLinks("Voir https://exemple.fr/a?b=1, puis http://x.org.");
    assert.deepEqual(
      segments.map((s) => s.type),
      ["text", "link", "text", "link", "text"],
    );
    assert.equal((segments[1] as { href: string }).href, "https://exemple.fr/a?b=1");
    assert.equal((segments[3] as { href: string }).href, "http://x.org");
  });

  it("ne produit jamais de lien pour javascript: ni de balise interprétée", () => {
    const segments = splitLinks("javascript:alert(1) <img src=x onerror=alert(1)>");
    assert.ok(segments.every((s) => s.type === "text"));
    assert.equal(segments.map((s) => s.value).join(""), "javascript:alert(1) <img src=x onerror=alert(1)>");
  });

  it("surligne les mentions enregistrées sur le message, pas le reste", () => {
    const tokens = mentionTokens({
      users: [{ userId: 3, firstName: "Marie", lastInitial: "D" }],
      tasks: [{ taskId: 9, name: "Accueil" }],
      all: true,
    });
    const segments = richSegments("Salut @Marie D. et @Tous, @Inconnu, rdv à @Accueil", tokens);
    const mentions = segments.filter((s) => s.type === "mention").map((s) => s.value);
    assert.deepEqual(mentions, ["@Marie D.", "@Tous", "@Accueil"]);
  });

  it("identifiants de mention retirés quand le texte est effacé", () => {
    const selected = [
      { kind: "user" as const, id: 3, label: "@Marie D." },
      { kind: "task" as const, id: 9, label: "@Accueil" },
      { kind: "all" as const, id: 0, label: "@Tous" },
    ];
    assert.deepEqual(toMentionTargets("Bonjour @Marie D. !", selected), { users: [3], tasks: [], all: false });
    assert.deepEqual(toMentionTargets("@Tous @Accueil", selected), { users: [], tasks: [9], all: true });
  });

  it("requête de mention au curseur et insertion", () => {
    assert.deepEqual(activeMentionQuery("Salut @ma", 9), { start: 6, query: "ma" });
    assert.equal(activeMentionQuery("mail@exemple", 12), null);
    assert.equal(activeMentionQuery("pas de mention", 5), null);
    const result = insertMention("Salut @ma suite", 9, 6, "@Marie D.");
    assert.equal(result.text, "Salut @Marie D.  suite");
    assert.equal(result.caret, 16);
  });
});

describe("fusion des messages", () => {
  it("dédoublonne par id et trie", () => {
    const merged = mergeMessages([msg(3), msg(1)], [msg(2), msg(3)]);
    assert.deepEqual(merged.map((m) => m.id), [1, 2, 3]);
  });

  it("conserve ackedByMe et mine absents d'une diffusion, ignore une version plus ancienne", () => {
    const known = msg(5, { ackedByMe: true, mine: true, version: 2, body: "récent" });
    const updated = mergeMessages([known], [msg(5, { version: 3, body: "modifié" })]);
    assert.equal(updated[0].ackedByMe, true);
    assert.equal(updated[0].mine, true);
    assert.equal(updated[0].body, "modifié");
    const stale = mergeMessages([known], [msg(5, { version: 1, body: "ancien" })]);
    assert.equal(stale[0].body, "récent");
  });

  it("mine déduit de l'auteur pour une diffusion", () => {
    assert.equal(normalizeIncoming(msg(1, { authorId: 7 }), 7).mine, true);
    assert.equal(normalizeIncoming(msg(1, { authorId: 7 }), 8).mine, false);
    assert.equal(normalizeIncoming(msg(1, { authorId: 7, mine: false }), 7).mine, false);
  });

  it("message en attente retiré quand le serveur confirme le même clientId", () => {
    const pending = [
      { clientId: "a", body: "1", mentions: { users: [], tasks: [], all: false }, status: "sending" as const, createdAt: "" },
      { clientId: "b", body: "2", mentions: { users: [], tasks: [], all: false }, status: "failed" as const, createdAt: "" },
    ];
    assert.deepEqual(dropConfirmed(pending, [msg(10, { clientId: "a" })]).map((p) => p.clientId), ["b"]);
  });
});

describe("séparateur « Nouveaux messages »", () => {
  it("placé avant le premier message non lu d'un autre", () => {
    const items = [msg(1), msg(2), msg(3, { mine: true }), msg(4), msg(5)];
    assert.equal(unreadSeparatorId(items, 2), 4);
    assert.equal(unreadSeparatorId(items, 5), null);
    assert.equal(unreadSeparatorId(items, 0), 1);
  });
});

describe("actions autorisées à l'affichage", () => {
  const now = new Date("2026-11-19T10:05:00.000Z").getTime();
  it("modification : mine, dans le délai, écriture ouverte, message actif", () => {
    const mine = msg(1, { mine: true });
    assert.equal(canEditMessage(mine, { write: true }, now), true);
    assert.equal(canEditMessage(mine, { write: false }, now), false);
    assert.equal(canEditMessage(mine, { write: true }, now + 20 * 60_000), false);
    assert.equal(canEditMessage(msg(1), { write: true }, now), false);
    assert.equal(canEditMessage(msg(1, { mine: true, status: "removed" }), { write: true }, now), false);
  });
  it("suppression : mine, écriture ouverte, message actif (sans délai)", () => {
    assert.equal(canDeleteMessage(msg(1, { mine: true }), { write: true }), true);
    assert.equal(canDeleteMessage(msg(1, { mine: true, status: "deleted" }), { write: true }), false);
    assert.equal(canDeleteMessage(msg(1, { mine: true }), { write: false }), false);
  });
});

describe("saisie en cours", () => {
  it("libellés de saisie", () => {
    assert.equal(typingLabel([]), "");
    assert.equal(typingLabel(["Marie D."]), "Marie D. écrit…");
    assert.equal(typingLabel(["Marie D.", "Paul L."]), "Marie D. et Paul L. écrivent…");
    assert.equal(typingLabel(["a", "b", "c"]), "3 personnes écrivent…");
  });
});
