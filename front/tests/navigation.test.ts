// Tests du menu compte (rubriques selon les droits réels).
// Lancement : npm run test:unit
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { getAccountLinks, getMenuGroups, getSpaceShortcut, groupForPath, getUserSpaces } from "../src/config/navigation.ts";

const volunteer = { id: 1, role: "volunteer" as const };
const admin = { id: 2, role: "admin" as const };
const keys = (groups: { key: string }[]) => groups.map((g) => g.key);
const routes = (groups: { items: { to: string }[] }[]) => groups.flatMap((g) => g.items.map((i) => i.to));

describe("menu compte : trois rubriques au plus et liens directs", () => {
  it("visiteur : aucun menu", () => {
    assert.deepEqual(getMenuGroups(null), []);
  });

  it("bénévole sans association : organisateur limité à la création d'association", () => {
    const groups = getMenuGroups(volunteer, false, false);
    assert.deepEqual(keys(groups), ["volunteer", "organizer", "discovery"]);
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
    assert.deepEqual(keys(groups), ["organizer"]);
    assert.deepEqual(getAccountLinks(admin).map((i) => i.to), ["/parametres", "/invitations"]);
    assert.ok(routes(groups).includes("/event/create"));
  });

  it("liens directs du compte : Mon profil, Paramètres, Invitations", () => {
    assert.deepEqual(getAccountLinks(null), []);
    assert.deepEqual(getAccountLinks(volunteer).map((i) => i.label), ["Mon profil", "Paramètres", "Invitations"]);
  });

  it("routes du menu (rubriques + liens directs), sans doublon (compte organisateur)", () => {
    const all = [...routes(getMenuGroups(volunteer, true, true)), ...getAccountLinks(volunteer).map((i) => i.to)];
    // Hors menu mais toujours accessibles : compétences (onglet du profil), notifications (cloche),
    // modération et accessibilité (page Paramètres, pied de page)
    for (const to of [
      "/profile-benevole/ProfileMain",
      "/mes-candidatures",
      "/mes-favoris",
      "/mes-recherches",
      "/mes-engagements",
      "/profile-benevole/ProfileHistory",
      "/mes-reconfirmations",
      // Conversations : icône de la barre et tableau de bord (plus dans le menu)
      "/mon-espace",
      "/mon-engagement",
      "/mes-associations",
      "/mes-evenements",
      "/event/create",
      "/notifications",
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
    assert.equal(groupForPath(groups, "/parametres"), null);
    assert.equal(groupForPath(groups, "/recherche"), null);
  });

  it("« Mes associations » retiré de la barre : présent dans la rubrique organisateur", () => {
    const shortcuts = getUserSpaces(volunteer, true).map((s) => getSpaceShortcut(s, volunteer));
    assert.ok(!shortcuts.some((s) => s?.to === "/mes-associations"));
    assert.ok(routes(getMenuGroups(volunteer, true, true)).includes("/mes-associations"));
  });
});
