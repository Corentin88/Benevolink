// Recette R2 : rafraîchissement du cache après une écriture sur un événement (suppression d'un
// brouillon sans relecture de sa fiche, qui renverrait 404). Lancement : npm run test:unit
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { refreshedAfterEventWrite } from "../src/utils/event-cache.ts";

describe("Cache des événements après une écriture", () => {
  it("écriture ordinaire : listes et fiches rafraîchies", () => {
    assert.equal(refreshedAfterEventWrite(["event", 12, 3]), true);
    assert.equal(refreshedAfterEventWrite(["events", "managed", {}]), true);
    assert.equal(refreshedAfterEventWrite(["homePage"]), true);
  });
  it("suppression : la fiche supprimée n'est jamais relue", () => {
    assert.equal(refreshedAfterEventWrite(["event", 12, 3], 12), false);
    assert.equal(refreshedAfterEventWrite(["event", 12, null], 12), false);
  });
  it("suppression : « Mes événements » et les autres fiches restent rafraîchies", () => {
    assert.equal(refreshedAfterEventWrite(["events", "managed", {}], 12), true);
    assert.equal(refreshedAfterEventWrite(["event", 13, 3], 12), true);
  });
  it("clés hors événements : jamais concernées", () => {
    assert.equal(refreshedAfterEventWrite(["profil", "me", 3]), false);
    assert.equal(refreshedAfterEventWrite(["profil", 12], 12), false);
  });
});
