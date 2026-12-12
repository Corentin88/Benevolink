// Tests des règles d'affichage de « Mon engagement » (node:test, sans dépendance).
// Lancement : npm run test:unit
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  badgeGroup,
  criterionValue,
  formatScore,
  karmaKind,
  karmaOriginLabel,
  matchesFilter,
  nextBadges,
  notificationTarget,
  progressRatio,
  remainingText,
  reviewsToDo,
  signed,
} from "../src/utils/engagement.ts";
import type { BadgeTrack, ReviewWindowItem } from "../src/interfaces/Engagement.ts";

const def = (over: Partial<BadgeTrack["best"] & object> = {}) => ({
  code: "volunteer.events.5",
  name: "Bénévole actif",
  description: "",
  icon: "sprout",
  family: "volunteer_general" as const,
  criterion: "events",
  refKey: null,
  threshold: 5,
  tier: null,
  ...over,
});

const track = (over: Partial<BadgeTrack>): BadgeTrack => ({
  family: "volunteer_general",
  criterion: "events",
  refKey: null,
  current: 0,
  best: null,
  next: { ...def(), remaining: 5 },
  ...over,
});

describe("badges", () => {
  it("classe les familles d'affichage", () => {
    assert.equal(badgeGroup({ family: "volunteer_general", criterion: "events" }), "participation");
    assert.equal(badgeGroup({ family: "volunteer_general", criterion: "late_replacements" }), "special");
    assert.equal(badgeGroup({ family: "volunteer_general", criterion: "distinct_organizations" }), "special");
    assert.equal(badgeGroup({ family: "volunteer_category", criterion: "category_events" }), "category");
    assert.equal(badgeGroup({ family: "volunteer_domain", criterion: "domain_events" }), "domain");
  });

  it("filtres : obtenus = un palier, en progression = palier suivant entamé", () => {
    const earned = track({ current: 6, best: def({ threshold: 5 }), next: { ...def({ threshold: 10 }), remaining: 4 } });
    const started = track({ current: 2 });
    const untouched = track({ current: 0 });
    const done = track({ current: 120, best: def({ threshold: 100 }), next: null });
    assert.deepEqual(
      [earned, started, untouched, done].map((t) => matchesFilter(t, "earned")),
      [true, false, false, true],
    );
    assert.deepEqual(
      [earned, started, untouched, done].map((t) => matchesFilter(t, "progress")),
      [true, true, false, false],
    );
    assert.ok([earned, started, untouched, done].every((t) => matchesFilter(t, "all")));
  });

  it("progression calculée sur le seuil de l'API, bornée", () => {
    assert.equal(progressRatio(track({ current: 2, next: { ...def({ threshold: 10 }), remaining: 8 } })), 0.2);
    assert.equal(progressRatio(track({ current: 12, next: { ...def({ threshold: 10 }), remaining: 0 } })), 1);
    assert.equal(progressRatio(track({ next: null })), 1);
  });

  it("prochains badges : pistes entamées et proches d'abord, sans palier final", () => {
    const a = track({ refKey: "a", current: 1, next: { ...def({ threshold: 10 }), remaining: 9 } });
    const b = track({ refKey: "b", current: 2, next: { ...def({ threshold: 3 }), remaining: 1 } });
    const c = track({ refKey: "c", current: 0, next: { ...def({ threshold: 1 }), remaining: 1 } });
    const d = track({ refKey: "d", current: 5, next: null });
    assert.deepEqual(nextBadges([a, b, c, d], 3).map((t) => t.refKey), ["b", "a", "c"]);
  });

  it("reste à faire avec l'unité du critère", () => {
    assert.equal(remainingText("events", 3), "Encore 3 événements");
    assert.equal(remainingText("distinct_organizations", 1), "Encore 1 association");
  });

  it("valeur d'un critère général ; null si la piste n'existe pas", () => {
    const tracks = [track({ current: 4 }), track({ criterion: "distinct_organizations", current: 2 })];
    assert.equal(criterionValue(tracks, "events"), 4);
    assert.equal(criterionValue(tracks, "distinct_organizations"), 2);
    assert.equal(criterionValue(tracks, "distinct_domains"), null);
  });
});

describe("karma", () => {
  it("distingue gain, pénalité et correction", () => {
    assert.equal(karmaKind({ operation: "grant", amount: 10 }), "gain");
    assert.equal(karmaKind({ operation: "grant", amount: -15 }), "penalty");
    assert.equal(karmaKind({ operation: "revoke", amount: -10 }), "correction");
    assert.equal(karmaKind({ operation: "revoke", amount: 15 }), "correction");
  });

  it("libelle l'origine métier sans motif", () => {
    assert.equal(karmaOriginLabel({ origin: "participation", reason: null, operation: "grant" }), "Participation validée");
    assert.equal(karmaOriginLabel({ origin: "missed_commitment", reason: "no_show", operation: "grant" }), "Absence non justifiée");
    assert.equal(
      karmaOriginLabel({ origin: "missed_commitment", reason: "late_withdrawal", operation: "revoke" }),
      "Correction : désistement tardif retenu",
    );
  });

  it("montants signés", () => {
    assert.equal(signed(10), "+10");
    assert.equal(signed(-15), "−15");
    assert.equal(signed(0), "0");
  });
});

describe("évaluations", () => {
  it("sans avis : « Pas encore évalué », jamais 0/5", () => {
    assert.equal(formatScore(null), "Pas encore évalué");
    assert.equal(formatScore(undefined), "Pas encore évalué");
    assert.equal(formatScore(4.333), "4,3/5");
  });

  it("à faire = état canSubmit de l'API", () => {
    const item = (canSubmit: boolean) => ({ canSubmit }) as ReviewWindowItem;
    assert.equal(reviewsToDo([item(true), item(false), item(true)]).length, 2);
  });
});

describe("notifications", () => {
  it("redirige les anciens liens vers Mon engagement", () => {
    assert.equal(notificationTarget("badge_awarded", "/profile-benevole"), "/mon-engagement/badges");
    assert.equal(notificationTarget("review_published", "/mes-candidatures"), "/mon-engagement/evaluations");
    assert.equal(notificationTarget("review_available", "/notifications"), "/notifications");
    // Équipe d'association : ancien lien de fiche → section de gestion (lot 6d.2)
    assert.equal(notificationTarget("review_published", "/club/4"), "/club/4/gestion/reputation/avis");
    assert.equal(notificationTarget("application_accepted", "/mes-candidatures"), "/mes-candidatures");
  });
});
