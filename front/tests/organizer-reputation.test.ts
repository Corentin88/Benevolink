// Repères de réputation côté organisateur (lot 6d.3). Lancement : npm run test:unit
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  experienceLabel,
  isMissionBadge,
  notificationTarget,
  orderHighlights,
  reviewsLabel,
} from "../src/utils/engagement.ts";

const badge = (family: string, refKey: string | null, threshold: number) => ({ family, refKey, threshold, code: `${family}:${refKey}:${threshold}` });

describe("candidats", () => {
  it("nouveau bénévole : libellé neutre, jamais disqualifiant", () => {
    assert.equal(experienceLabel(0), "Première participation possible");
    assert.equal(experienceLabel(1), "1 événement réalisé");
    assert.equal(experienceLabel(12), "12 événements réalisés");
  });

  it("sans avis : « Pas encore évalué », jamais 0/5", () => {
    assert.equal(reviewsLabel(null), "Pas encore évalué");
    assert.equal(reviewsLabel({ count: 0, overall: null }), "Pas encore évalué");
    assert.equal(reviewsLabel({ count: 3, overall: 4.333 }), "4,3/5 · 3 avis");
  });

  it("badge de la mission : catégorie par identifiant stable, pas par libellé approchant", () => {
    assert.equal(isMissionBadge(badge("volunteer_category", "Logistique", 3), ["Logistique"]), true);
    assert.equal(isMissionBadge(badge("volunteer_category", "Logistique", 3), ["logistique"]), false);
    assert.equal(isMissionBadge(badge("volunteer_general", null, 5), ["Logistique"]), false);
    assert.equal(isMissionBadge(badge("volunteer_domain", "Logistique", 3), ["Logistique"]), false);
  });

  it("badges de la mission affichés d'abord ; ordre des badges seulement (jamais des candidats)", () => {
    const list = [badge("volunteer_general", null, 10), badge("volunteer_category", "Accueil et information", 3)];
    const ordered = orderHighlights(list, ["Accueil et information"]);
    assert.deepEqual(ordered.map((b) => b.family), ["volunteer_category", "volunteer_general"]);
    assert.equal(list[0].family, "volunteer_general", "liste d'origine intacte");
  });
});

describe("notifications organisateur", () => {
  it("évaluations à faire : lien direct vers l'événement conservé ; ancien lien inchangé", () => {
    assert.equal(notificationTarget("review_available", "/feedback/12"), "/feedback/12");
    assert.equal(notificationTarget("review_available", "/notifications"), "/notifications");
    assert.equal(notificationTarget("review_published", "/club/3/gestion/reputation/avis"), "/club/3/gestion/reputation/avis");
    assert.equal(notificationTarget("review_published", "/mes-candidatures"), "/mon-engagement/evaluations");
  });
});

describe("états de dépôt (lot 6e)", () => {
  it("message explicite pour chaque état de l'API, neutre si inconnu", async () => {
    const { submitStateMessage } = await import("../src/utils/engagement.ts");
    assert.equal(submitStateMessage("expired"), "Délai d'évaluation dépassé.");
    assert.equal(submitStateMessage("own_organization"), "Vous gérez cette association : vous ne pouvez pas l'évaluer.");
    assert.equal(submitStateMessage("not_eligible"), "Participation non retenue : aucune évaluation possible.");
    assert.equal(submitStateMessage("self"), "Vous ne pouvez pas évaluer votre propre participation.");
    assert.equal(submitStateMessage("inconnu"), "Aucune évaluation possible.");
  });
});
