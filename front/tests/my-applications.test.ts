// Recette R1 : messages de « Mes candidatures » dont la carte quitte la liste en cours
// (proposition de place traitée, candidature retirée, désistement). Lancement : npm run test:unit
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isDetachedFeedback } from "../src/utils/my-applications.ts";

describe("Mes candidatures : message d'une action dont la carte a quitté la liste", () => {
  it("désistement : la mission n'est plus listée → message en tête de page", () => {
    assert.equal(isDetachedFeedback("m12", ["m7", "o3"]), true);
  });
  it("proposition acceptée ou refusée : la proposition n'est plus listée → message en tête de page", () => {
    assert.equal(isDetachedFeedback("o3", ["m12"]), true);
  });
  it("carte encore affichée (échec de l'action) : le message reste dans la carte, pas en double", () => {
    assert.equal(isDetachedFeedback("m12", ["m12"]), false);
    assert.equal(isDetachedFeedback("o3", ["o3", "m12"]), false);
  });
  it("candidature retirée : la candidature n'est plus listée → message en tête de page", () => {
    assert.equal(isDetachedFeedback("a5", ["o3", "m12"]), true);
  });
  it("candidature encore affichée (échec du retrait) : message dans la carte seulement", () => {
    assert.equal(isDetachedFeedback("a5", ["a5", "m12"]), false);
  });
  it("clé inconnue : jamais affichée en tête de page", () => {
    assert.equal(isDetachedFeedback("x1", []), false);
  });
});

// Recette R2 : réponse à un changement d'horaire (« Changements d'horaires »)
describe("Changements d'horaires : message d'une réponse dont la carte a quitté « À traiter »", () => {
  it("horaire accepté ou refusé : la carte n'est plus dans « À traiter » → message en tête de page", () => {
    assert.equal(isDetachedFeedback("r4", ["r9"]), true);
    assert.equal(isDetachedFeedback("r4", []), true);
  });
  it("carte affichée (échec de la réponse, ou onglet Historique) : message dans la carte, pas en double", () => {
    assert.equal(isDetachedFeedback("r4", ["r4", "r9"]), false);
  });
});
