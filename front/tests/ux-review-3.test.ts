// Recette UX 3 : carte (points superposés), évaluation centralisée, tableau de bord bénévole,
// préférences d'accessibilité, navigation principale.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { groupStacks, shouldListCluster, sortStack, stackKey } from "../src/utils/map-stacks.ts";
import {
  boardProgress,
  boardStatus,
  collectiveCandidates,
  collectiveExcluded,
  retryAfterMs,
  draftComplete,
  draftDirty,
  filterVolunteers,
  missionOptions,
  type BoardVolunteer,
} from "../src/utils/review-board.ts";
import { volunteerToDo } from "../src/utils/volunteer-dashboard.ts";
import { DEFAULT_A11Y, a11yAttributes, isDefaultA11y, parseA11y } from "../src/utils/a11y-preferences.ts";
import { PUBLIC_NAV, getAccountLinks, getMenuGroups, getSpaceShortcut } from "../src/config/navigation.ts";

describe("carte : points superposés", () => {
  const a = { lat: 45.8992, lng: 6.1294, name: "B", start: "2027-05-02T08:00:00Z" };
  const b = { lat: 45.89920001, lng: 6.12940001, name: "A", start: "2027-05-01T08:00:00Z" };
  const c = { lat: 48.85, lng: 2.35, name: "C", start: null };

  it("regroupe les coordonnées identiques (≈ 1 m)", () => {
    const stacks = groupStacks([a, b, c]);
    assert.equal(stacks.get(stackKey(a))?.length, 2);
    assert.equal(stacks.get(stackKey(c))?.length, 1);
  });

  it("liste au lieu de zoomer : mêmes coordonnées ou zoom bloqué ; sinon zoom", () => {
    assert.equal(shouldListCluster(["x", "x", "x"], 16, 10, 14), true);
    assert.equal(shouldListCluster(["x", "y"], 15, 14, 14), true, "zoom maximal dépassé");
    assert.equal(shouldListCluster(["x", "y"], 12, 12, 14), true, "zoom qui n'avance plus : pas de boucle");
    assert.equal(shouldListCluster(["x", "y"], 12, 9, 14), false);
  });

  it("liste triée par date (sans date en dernier), puis nom", () => {
    assert.deepEqual(sortStack([c, a, b]).map((p) => p.name), ["A", "B", "C"]);
  });
});

describe("évaluation centralisée", () => {
  const v = (id: number, over: Partial<BoardVolunteer> = {}): BoardVolunteer => ({
    id,
    first_name: `P${id}`,
    last_name: "N",
    missions: [{ taskId: 1, taskName: "Accueil", slotId: 10, start: "2027-01-01T08:00:00Z", end: "2027-01-01T10:00:00Z" }],
    review: null,
    isSelf: false,
    canSubmit: true,
    canEdit: false,
    state: "can_submit",
    ...over,
  });
  const saved = { status: "pending", criteria: { punctuality: 4, communication: 5, commitment: 3 }, comment: "Merci" };
  const list = [
    v(1),
    v(2, { missions: [{ taskId: 2, taskName: "Buvette", slotId: 20, start: "2027-01-01T12:00:00Z", end: "2027-01-01T14:00:00Z" }] }),
    v(3, { review: saved, canSubmit: false, canEdit: true, state: "editable" }),
    v(4, { isSelf: true, canSubmit: false, state: "self" }),
    v(5, { review: { ...saved, status: "published" }, canSubmit: false, state: "submitted" }),
  ];

  it("états : à évaluer, enregistrée modifiable, close", () => {
    assert.deepEqual(list.map(boardStatus), ["todo", "todo", "saved", "closed", "closed"]);
  });

  it("filtres par mission, créneau et état", () => {
    assert.deepEqual(filterVolunteers(list, { taskId: 2, slotId: null, status: "all" }).map((x) => x.id), [2]);
    assert.deepEqual(filterVolunteers(list, { taskId: 1, slotId: 10, status: "todo" }).map((x) => x.id), [1]);
    assert.deepEqual(filterVolunteers(list, { taskId: null, slotId: null, status: "saved" }).map((x) => x.id), [3]);
  });

  it("options de missions triées avec leurs créneaux", () => {
    const opts = missionOptions(list);
    assert.deepEqual(opts.map((o) => o.taskName), ["Accueil", "Buvette"]);
    assert.equal(opts[0].slots.length, 1);
  });

  it("progression hors auto-évaluation", () => {
    assert.deepEqual(boardProgress(list), { total: 4, done: 2, todo: 2 });
  });

  it("brouillon : complet seulement avec les trois notes ; modifié par rapport à l'avis enregistré", () => {
    assert.equal(draftComplete({ scores: { punctuality: 4, communication: 5 }, comment: "" }), false);
    assert.equal(draftComplete({ scores: { punctuality: 4, communication: 5, commitment: 1 }, comment: "" }), true);
    assert.equal(draftDirty({ scores: { ...saved.criteria }, comment: "Merci " }, saved), false);
    assert.equal(draftDirty({ scores: { ...saved.criteria, commitment: 4 }, comment: "Merci" }, saved), true);
    assert.equal(draftDirty({ scores: {}, comment: "" }, null), false);
  });
});

describe("évaluation collective", () => {
  const base: BoardVolunteer = {
    id: 0,
    first_name: "",
    last_name: "",
    review: null,
    isSelf: false,
    canSubmit: true,
    canEdit: false,
    state: "can_submit",
  };
  const m = (taskId: number, slotId: number) => ({ taskId, taskName: `T${taskId}`, slotId, start: "2027-01-01T08:00:00Z", end: "2027-01-01T10:00:00Z" });
  const saved = { status: "pending", criteria: { punctuality: 3, communication: 3, commitment: 3 }, comment: null };
  const list: BoardVolunteer[] = [
    { ...base, id: 1, missions: [m(1, 10), m(2, 20)] }, // deux missions : une seule évaluation
    { ...base, id: 2, missions: [m(1, 11)] },
    { ...base, id: 3, missions: [m(1, 10)], review: saved, canSubmit: false, canEdit: true, state: "editable" },
    { ...base, id: 4, missions: [m(1, 10)], isSelf: true, canSubmit: false, state: "self" },
    { ...base, id: 5, missions: [m(2, 20)], canSubmit: false, state: "expired" },
  ];

  it("événement, mission, créneau : seuls les bénévoles encore évaluables, une fois chacun", () => {
    assert.deepEqual(collectiveCandidates(list, { taskId: null, slotId: null }).map((v) => v.id), [1, 2]);
    assert.deepEqual(collectiveCandidates(list, { taskId: 2, slotId: null }).map((v) => v.id), [1]);
    assert.deepEqual(collectiveCandidates(list, { taskId: 1, slotId: 10 }).map((v) => v.id), [1]);
  });

  it("motifs de non-proposition : déjà évalué, hors délai, soi-même", () => {
    assert.deepEqual(collectiveExcluded(list, { taskId: null, slotId: null }), { alreadyReviewed: 1, self: 1, closed: 1 });
  });

  it("attente sur 429 : en-tête Retry-After borné", () => {
    assert.equal(retryAfterMs("12"), 12_000);
    assert.equal(retryAfterMs("600"), 65_000);
    assert.equal(retryAfterMs(undefined), 30_000);
  });
});

describe("tableau de bord bénévole", () => {
  it("actions en attente non nulles, propositions en premier", () => {
    const todo = volunteerToDo(
      {
        managedToDecide: 3,
        managedEvents: 1,
        myApplications: 2,
        offers: 1,
        reconfirmations: 0,
        attendanceToRecord: 0,
        reviewsToDo: 1,
        canCreateEvent: false,
      },
      4,
    );
    assert.deepEqual(todo.map((t) => t.key), ["offers", "reviews", "notifications", "applications"]);
    assert.equal(todo[0].label, "proposition de place");
    assert.equal(todo[2].label, "notifications non lues");
  });

  it("sans données : rien à traiter", () => {
    assert.deepEqual(volunteerToDo(null, 0), []);
  });
});

describe("préférences d'accessibilité", () => {
  it("lecture tolérante et attributs", () => {
    assert.deepEqual(parseA11y(null), DEFAULT_A11Y);
    assert.deepEqual(parseA11y("pas du json"), DEFAULT_A11Y);
    const p = parseA11y(JSON.stringify({ textSize: "xlarge", contrast: true, reduceMotion: "oui" }));
    assert.equal(p.textSize, "xlarge");
    assert.equal(p.reduceMotion, false);
    assert.deepEqual(a11yAttributes(p), {
      "data-a11y-text": "xlarge",
      "data-a11y-contrast": "high",
      "data-a11y-motion": null,
      "data-a11y-spacing": null,
      "data-a11y-readable": null,
    });
    assert.equal(isDefaultA11y(DEFAULT_A11Y), true);
    assert.equal(isDefaultA11y(p), false);
  });
});

describe("navigation principale et espace bénévole", () => {
  const volunteer = { id: 1, role: "volunteer" } as const;
  it("pas d'onglet « Carte » ; « Mon espace » ouvre le tableau de bord", () => {
    assert.deepEqual(PUBLIC_NAV.map((i) => i.label), ["Événements", "Rechercher"]);
    assert.equal(getSpaceShortcut("volunteer", volunteer)?.to, "/mon-espace");
  });

  it("espace bénévole sur un niveau ; profil en lien direct du compte", () => {
    const groups = getMenuGroups(volunteer, false);
    const vol = groups.find((g) => g.key === "volunteer")!;
    assert.equal(vol.items[0].to, "/mon-espace");
    assert.ok(vol.items.length <= 6);
    const account = getAccountLinks(volunteer).map((i) => i.to);
    assert.ok(account.includes("/profile-benevole/ProfileMain"));
  });
});
