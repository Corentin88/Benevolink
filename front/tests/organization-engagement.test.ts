// Règles d'affichage de la réputation des associations (lot 6d.2). Lancement : npm run test:unit
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  formatMonth,
  formatScore,
  karmaDemonstrated,
  matchesFilter,
  notificationTarget,
  organizationBadgeGroup,
  remainingText,
} from "../src/utils/engagement.ts";
import type { BadgeTrack } from "../src/interfaces/Engagement.ts";

describe("badges associatifs", () => {
  it("familles : événements réalisés, domaines, mobilisation, générales", () => {
    assert.equal(organizationBadgeGroup({ family: "organization_general", criterion: "realized_events" }), "realized");
    assert.equal(organizationBadgeGroup({ family: "organization_domain", criterion: "domain_realized_events" }), "domain");
    assert.equal(organizationBadgeGroup({ family: "organization_mobilization", criterion: "distinct_volunteers" }), "mobilization");
    assert.equal(organizationBadgeGroup({ family: "organization_general", criterion: "distinct_volunteers" }), "general");
  });

  it("reste à faire en unités associatives (valeur de l'API)", () => {
    assert.equal(remainingText("realized_events", 1), "Encore 1 événement réalisé");
    assert.equal(remainingText("distinct_volunteers", 4), "Encore 4 bénévoles");
  });

  it("filtres obtenus / en progression sur les compteurs de l'API", () => {
    const next = { code: "x", name: "x", description: "", icon: "flag", family: "organization_general" as const, criterion: "realized_events", refKey: null, threshold: 5, tier: null, remaining: 3 };
    const track = (best: boolean, current: number): BadgeTrack => ({
      family: "organization_general",
      criterion: "realized_events",
      refKey: null,
      current,
      best: best ? { ...next, threshold: 1 } : null,
      next,
    });
    assert.equal(matchesFilter(track(true, 2), "earned"), true);
    assert.equal(matchesFilter(track(false, 0), "earned"), false);
    assert.equal(matchesFilter(track(false, 0), "progress"), false);
    assert.equal(matchesFilter(track(false, 2), "progress"), true);
  });
});

describe("réputation publique", () => {
  it("sans avis : « Pas encore évaluée », jamais 0/5", () => {
    assert.equal(formatScore(null, "Pas encore évaluée"), "Pas encore évaluée");
    assert.equal(formatScore(3.5, "Pas encore évaluée"), "3,5/5");
  });

  it("karma initial non présenté comme démontré sans événement réalisé", () => {
    assert.equal(karmaDemonstrated({ realizedEvents: 0 }), false);
    assert.equal(karmaDemonstrated({ realizedEvents: 1 }), true);
  });

  it("mois de publication seul (jamais le jour)", () => {
    assert.equal(formatMonth("2026-11"), "novembre 2026");
    assert.equal(formatMonth(null), "");
    assert.equal(formatMonth("2026-11-18"), "");
  });
});

describe("notifications d'équipe", () => {
  it("anciens liens de fiche → section de gestion ; nouveaux liens inchangés", () => {
    assert.equal(notificationTarget("badge_awarded", "/club/7"), "/club/7/gestion/reputation/badges");
    assert.equal(notificationTarget("review_moderation", "/club/7"), "/club/7/gestion/reputation/avis");
    assert.equal(notificationTarget("review_response_received", "/club/7/gestion/reputation/avis"), "/club/7/gestion/reputation/avis");
    assert.equal(notificationTarget("club_suspended", "/club/7"), "/club/7");
    assert.equal(notificationTarget("badge_awarded", "/profile-benevole"), "/mon-engagement/badges");
  });
});
