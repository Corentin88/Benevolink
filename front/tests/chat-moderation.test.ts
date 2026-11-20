// Règles d'affichage de la modération du chat (lots 7h-7j). Lancement : npm run test:unit
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  availableAdminActions,
  canContestDecision,
  decisionMeasures,
  exclusionStateLabel,
  isModeratable,
  isValidNote,
  isValidReason,
  moderationErrorText,
  moderationKindLabel,
  needsSuspendConfirmation,
  participantModeration,
  REPORT_REASONS,
  reportReasonLabel,
  toggleMeasure,
} from "../src/utils/chat-moderation.ts";
import { missedMessageCount, missedMessagesLabel, registerMissedMessages, uploaderName } from "../src/utils/chat.ts";
import { capabilityAccess } from "../src/utils/event-capabilities.ts";
import type { ChatMessage } from "../src/interfaces/Chat.ts";

const msg = (id: number, extra: Partial<ChatMessage> = {}) =>
  ({ id, status: "active", mine: false, ...extra }) as unknown as ChatMessage;

describe("libellés de motifs et de mesures", () => {
  it("couvre les 8 motifs du contrat", () => {
    assert.equal(REPORT_REASONS.length, 8);
    assert.equal(reportReasonLabel("harassment"), "Harcèlement ou insultes");
    assert.equal(reportReasonLabel("abuse_of_power"), "Abus de pouvoir");
    assert.equal(reportReasonLabel("inconnu"), "inconnu");
  });
  it("libelle les mesures et l'état d'une exclusion", () => {
    assert.equal(moderationKindLabel("exclusion"), "Exclusion de l'événement");
    assert.equal(exclusionStateLabel({ kind: "exclusion", exclusionActive: true }), "Exclusion en vigueur");
    assert.equal(exclusionStateLabel({ kind: "exclusion", exclusionActive: false }), "Exclusion levée");
    assert.equal(exclusionStateLabel({ kind: "warning", exclusionActive: null }), null);
  });
  it("messages d'erreur : le message de l'API prime, sinon le repli du code", () => {
    assert.equal(moderationErrorText("EVENT_EXCLUDED", "Vous êtes exclu.", "x"), "Vous êtes exclu.");
    assert.match(moderationErrorText("MODERATION_HIERARCHY", "", "x"), /modérer/);
    assert.equal(moderationErrorText(undefined, undefined, "repli"), "repli");
  });
});

describe("motifs et notes", () => {
  it("motif de 3 à 500 caractères après suppression des espaces", () => {
    assert.equal(isValidReason("  ab  "), false);
    assert.equal(isValidReason(" abc "), true);
    assert.equal(isValidReason("a".repeat(501)), false);
  });
  it("note de décision de 3 à 1000 caractères", () => {
    assert.equal(isValidNote("ok"), false);
    assert.equal(isValidNote("a".repeat(1000)), true);
    assert.equal(isValidNote("a".repeat(1001)), false);
  });
});

describe("droits de modération (repli côté front)", () => {
  it("la valeur du serveur prime", () => {
    assert.equal(isModeratable(msg(1, { moderatable: false, authorRole: "volunteer" }), "principal", true), false);
    assert.equal(isModeratable(msg(1, { moderatable: true }), "volunteer", false), true);
  });
  it("sans valeur : rang strictement supérieur, jamais le sien, message actif, droit de modérer", () => {
    assert.equal(isModeratable(msg(1, { authorRole: "volunteer" }), "manager", true), true);
    assert.equal(isModeratable(msg(1, { authorRole: "manager" }), "manager", true), false);
    assert.equal(isModeratable(msg(1, { authorRole: "co_organizer" }), "principal", true), true);
    assert.equal(isModeratable(msg(1, { authorRole: "volunteer", mine: true }), "principal", true), false);
    assert.equal(isModeratable(msg(1, { authorRole: "volunteer", status: "removed" }), "principal", true), false);
    assert.equal(isModeratable(msg(1, { authorRole: "volunteer" }), "principal", false), false);
    assert.equal(isModeratable(msg(1, { authorRole: "volunteer" }), null, true), false);
  });
  it("droits sur un participant : repli par rang, exclusion au principal seul", () => {
    const p = { userId: 5, role: "volunteer" as const };
    assert.deepEqual(participantModeration(p, "principal", 1, true, true), { warn: true, exclude: true });
    assert.deepEqual(participantModeration(p, "manager", 1, true, false), { warn: true, exclude: false });
    assert.deepEqual(participantModeration(p, "principal", 5, true, true), { warn: false, exclude: false });
    assert.deepEqual(participantModeration({ ...p, role: "co_organizer" }, "manager", 1, true, false), { warn: true, exclude: false });
    assert.deepEqual(participantModeration({ ...p, moderation: { warn: false, exclude: true } }, "volunteer", 1, false, false), { warn: false, exclude: true });
  });
});

describe("décision d'administration", () => {
  const actions = { remove: true, restore: false, warn: true, liftExclusion: false, suspend: true };
  it("ne propose que les cases autorisées par le serveur", () => {
    assert.deepEqual(availableAdminActions(actions), ["remove", "warn", "suspend"]);
    assert.deepEqual(availableAdminActions(null), []);
  });
  it("rejeter n'envoie aucune mesure ; retenir envoie les cases cochées autorisées", () => {
    const allowed = availableAdminActions(actions);
    assert.deepEqual(decisionMeasures("rejected", { remove: true }, allowed), {});
    assert.deepEqual(decisionMeasures("upheld", { remove: true, restore: true, warn: false }, allowed), { remove: true });
  });
  it("retirer et rétablir s'excluent ; la suspension exige une confirmation", () => {
    assert.deepEqual(toggleMeasure({ restore: true }, "remove", true), { restore: false, remove: true });
    assert.equal(needsSuspendConfirmation({ suspend: true }), true);
    assert.equal(needsSuspendConfirmation({ suspend: false, warn: true }), false);
  });
  it("une décision n'est contestable qu'une fois", () => {
    assert.equal(canContestDecision({ contestable: true, contestReportId: null }), true);
    assert.equal(canContestDecision({ contestable: true, contestReportId: 4 }), false);
    assert.equal(canContestDecision({ contestable: false, contestReportId: null }), false);
  });
});

describe("bandeau « nouveaux messages » (lecture d'un ancien segment)", () => {
  const known = new Set([10, 11, 12]);
  it("ne compte rien dans la fenêtre finale", () => {
    assert.deepEqual(registerMissedMessages([], [msg(20)], known, false), []);
  });
  it("compte les messages plus récents, sans doublon ni message du compte, ni ancien message modifié", () => {
    let missed = registerMissedMessages([], [msg(20), msg(21, { mine: true }), msg(5)], known, true);
    assert.deepEqual(missed, [20]);
    missed = registerMissedMessages(missed, [msg(20), msg(22)], known, true);
    assert.deepEqual(missed, [20, 22]);
    assert.deepEqual(registerMissedMessages(missed, [msg(30, { status: "deleted" })], known, true), [20, 22]);
  });
  it("le nombre affiché retombe à zéro quand les messages sont chargés ou la fin atteinte", () => {
    assert.equal(missedMessageCount([20, 22], known, true), 2);
    assert.equal(missedMessageCount([20, 22], new Set([...known, 20]), true), 1);
    assert.equal(missedMessageCount([20, 22], known, false), 0);
  });
  it("libellé singulier / pluriel", () => {
    assert.equal(missedMessagesLabel(1), "1 nouveau message");
    assert.equal(missedMessagesLabel(3), "3 nouveaux messages");
  });
});

describe("déposant d'un fichier et gardes de capacité", () => {
  it("prénom + initiale, « Compte supprimé » si le compte n'existe plus", () => {
    assert.equal(uploaderName({ userId: 1, firstName: "Marie", lastInitial: "D", photo: null }), "Marie D.");
    assert.equal(uploaderName(null), "Compte supprimé");
    assert.equal(uploaderName(undefined), "Compte supprimé");
  });
  it("garde : inconnu sans événement, autorisé ou refusé selon la capacité", () => {
    assert.equal(capabilityAccess(null, "applications"), "unknown");
    assert.equal(capabilityAccess({ capabilities: ["attendance"] }, "applications"), "denied");
    assert.equal(capabilityAccess({ capabilities: ["applications", "tasks"] }, "applications"), "allowed");
    assert.equal(capabilityAccess({ canManage: true }, "attendance"), "allowed");
    assert.equal(capabilityAccess({ canManage: false }, "attendance"), "denied");
  });
});
