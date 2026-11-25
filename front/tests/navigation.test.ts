// Tests du menu compte (rubriques selon les droits réels) et du regroupement des sections de l'accueil.
// Lancement : npm run test:unit
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { getMenuGroups, getSpaceShortcut, groupForPath, getUserSpaces } from "../src/config/navigation.ts";
import { homeBlocks } from "../src/utils/home-sections.ts";

const volunteer = { id: 1, role: "volunteer" as const };
const admin = { id: 2, role: "admin" as const };
const keys = (groups: { key: string }[]) => groups.map((g) => g.key);
const routes = (groups: { items: { to: string }[] }[]) => groups.flatMap((g) => g.items.map((i) => i.to));

describe("menu compte : quatre rubriques au plus", () => {
  it("visiteur : aucun menu", () => {
    assert.deepEqual(getMenuGroups(null), []);
  });

  it("bénévole sans association : organisateur limité à la création d'association", () => {
    const groups = getMenuGroups(volunteer, false, false);
    assert.deepEqual(keys(groups), ["volunteer", "organizer", "discovery", "account"]);
    const organizer = groups.find((g) => g.key === "organizer")!;
    assert.deepEqual(organizer.items.map((i) => i.to), ["/club/create"]);
    assert.ok(!routes(groups).includes("/mes-evenements"));
  });

  it("membre d'association : gestion complète, sans « Créer une association »", () => {
    const groups = getMenuGroups(volunteer, true, true);
    const organizer = groups.find((g) => g.key === "organizer")!.items.map((i) => i.to);
    assert.deepEqual(organizer, ["/mes-associations", "/mes-evenements", "/event/create", "/notifications"]);
  });

  it("délégué non membre : ni création d'événement, création d'association possible", () => {
    const organizer = getMenuGroups(volunteer, true, false)
      .find((g) => g.key === "organizer")!
      .items.map((i) => i.to);
    assert.ok(organizer.includes("/mes-evenements"));
    assert.ok(!organizer.includes("/event/create"));
    assert.ok(organizer.includes("/club/create"));
  });

  it("admin : ni espace bénévole ni favoris, organisateur complet", () => {
    const groups = getMenuGroups(admin, true, true);
    assert.deepEqual(keys(groups), ["organizer", "account"]);
    assert.ok(routes(groups).includes("/event/create"));
  });

  it("toutes les routes du menu précédent restent accessibles (compte organisateur)", () => {
    const all = routes(getMenuGroups(volunteer, true, true));
    for (const to of [
      "/profile-benevole/ProfileMain",
      "/profile-benevole/ProfileSkills",
      "/mes-candidatures",
      "/mes-favoris",
      "/mes-recherches",
      "/mes-engagements",
      "/profile-benevole/ProfileHistory",
      "/mes-reconfirmations",
      "/mes-conversations",
      "/mon-engagement",
      "/mes-associations",
      "/mes-evenements",
      "/event/create",
      "/notifications",
      "/mes-notifications",
      "/moderation",
      "/invitations",
      "/parametres",
    ]) {
      assert.ok(all.includes(to), to);
    }
    assert.equal(new Set(all).size, all.length, "aucune entrée en double");
  });

  it("rubrique active selon l'URL (sous-pages comprises)", () => {
    const groups = getMenuGroups(volunteer, true, true);
    assert.equal(groupForPath(groups, "/mon-engagement/badges"), "volunteer");
    assert.equal(groupForPath(groups, "/mes-recherches"), "discovery");
    assert.equal(groupForPath(groups, "/parametres"), "account");
    assert.equal(groupForPath(groups, "/recherche"), null);
  });

  it("« Mes associations » retiré de la barre : présent dans la rubrique organisateur", () => {
    const shortcuts = getUserSpaces(volunteer, true).map((s) => getSpaceShortcut(s, volunteer));
    assert.ok(!shortcuts.some((s) => s?.to === "/mes-associations"));
    assert.ok(routes(getMenuGroups(volunteer, true, true)).includes("/mes-associations"));
  });
});

describe("accueil : sections peu remplies regroupées", () => {
  const s = (key: string, n: number) => ({ key, items: Array.from({ length: n }, (_, i) => i) });

  it("sections consécutives de ≤ 2 cartes regroupées, ordre et cartes conservés", () => {
    const blocks = homeBlocks([s("a", 1), s("b", 2), s("c", 6), s("d", 0), s("e", 1)]);
    assert.deepEqual(
      blocks.map((b) => (b.compact ? b.sections.map((x) => x.key) : b.section.key)),
      [["a", "b"], "c", ["e"]],
    );
    const cards = blocks.flatMap((b) => (b.compact ? b.sections : [b.section])).reduce((n, x) => n + x.items.length, 0);
    assert.equal(cards, 10);
  });

  it("aucune section : aucun bloc", () => {
    assert.deepEqual(homeBlocks([s("a", 0)]), []);
  });
});
