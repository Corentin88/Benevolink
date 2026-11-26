// Recette UX : accueil en onglets, images choisies avant création, zone d'ouverture de la carte,
// navigation de gestion d'un événement. Lancement : npm run test:unit
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { homeGroup, homeLayout, themeCriteria } from "../src/utils/home-sections.ts";
import { failureSummary, finalizeGallery, makeCover, moveItem, type PendingImage } from "../src/utils/pending-images.ts";
import { preferredMapHome } from "../src/utils/map-home.ts";
import { eventManageLinks } from "../src/utils/event-capabilities.ts";

describe("accueil : regroupement des sections", () => {
  const titles = new Map([
    ["urgent", "Besoin urgent de bénévoles"],
    ["favorites", "Vos favoris"],
    ["type:Culture", "Événements Culture"],
    ["category:accueil", "Missions : Accueil et information"],
  ]);

  it("trois zones, ordre de l'API conservé, aucune clé en double", () => {
    const layout = homeLayout(
      ["urgent", "favorites", "recommended", "type:Culture", "urgent", "category:accueil", "new"],
      titles,
    );
    assert.deepEqual(layout.discover.map((t) => t.label), ["Urgents", "Pour vous", "Récents"]);
    assert.deepEqual(layout.personal.map((t) => t.label), ["Favoris"]);
    assert.deepEqual(layout.themes.map((t) => t.label), ["Culture", "Missions · Accueil et information"]);
    assert.equal(layout.discover[0].title, "Besoin urgent de bénévoles");
  });

  it("thèmes : critères de recherche dérivés de la clé", () => {
    assert.deepEqual(themeCriteria("type:Sport"), { types: "Sport" });
    assert.deepEqual(themeCriteria("category:logistique"), { mode: "missions", categories: "logistique", availability: "available" });
    assert.equal(themeCriteria("urgent"), null);
    assert.equal(homeGroup("saved-searches"), "personal");
    assert.equal(homeGroup("nearby"), "discover");
  });

  it("aucune section : aucune zone", () => {
    assert.deepEqual(homeLayout([], new Map()), { discover: [], personal: [], themes: [] });
  });
});

describe("images choisies avant la création", () => {
  const img = (name: string, alt = ""): PendingImage => ({ key: name, file: { name } as File, preview: `blob:${name}`, alt });

  it("réorganisation et couverture = première image", () => {
    assert.deepEqual(moveItem(["a", "b", "c"], 2, 0), ["c", "a", "b"]);
    assert.deepEqual(moveItem(["a", "b"], 0, 5), ["a", "b"]);
    assert.deepEqual(makeCover(["a", "b", "c"], 1), ["b", "a", "c"]);
  });

  it("envoi dans l'ordre choisi, textes alternatifs, échecs signalés sans interruption", async () => {
    const sent: string[] = [];
    const alts: [number, string][] = [];
    const result = await finalizeGallery(
      [img("1.jpg", " Façade "), img("2.jpg"), img("3.jpg", "Stand")],
      async (file, index) => {
        if (file.name === "2.jpg") throw new Error("MEDIA_LIMIT");
        sent.push(file.name);
        return { id: index + 10 };
      },
      async (media, alt) => {
        alts.push([media.id, alt]);
      },
      (e) => (e as Error).message,
    );
    assert.deepEqual(sent, ["1.jpg", "3.jpg"]);
    assert.deepEqual(alts, [
      [10, "Façade"],
      [12, "Stand"],
    ]);
    assert.equal(result.uploaded, 2);
    assert.deepEqual(result.failures, [{ name: "2.jpg", message: "MEDIA_LIMIT" }]);
    assert.match(failureSummary(result.failures), /Une image n'a pas pu être ajoutée — « 2\.jpg »/);
    assert.equal(failureSummary([]), "");
  });
});

describe("carte : zone d'ouverture", () => {
  const place = (label: string, isPrimary: boolean) => ({ label, isPrimary, lat: 48.69, lng: 6.18, radiusKm: 15 });

  it("lieu principal, sinon premier lieu, sinon France (null)", () => {
    assert.equal(preferredMapHome([place("Metz", false), place("Nancy", true)])?.label, "Nancy");
    assert.equal(preferredMapHome([place("Metz", false)])?.label, "Metz");
    assert.equal(preferredMapHome([]), null);
    assert.equal(preferredMapHome(undefined), null);
  });
});

describe("gestion d'un événement : liens directs selon les capacités", () => {
  const keys = (links: { key: string }[]) => links.map((l) => l.key);

  it("membre, événement terminé : participations et évaluations, pas de modification", () => {
    assert.deepEqual(keys(eventManageLinks({ id: 4, status: "end", canManage: true }, 9)), [
      "view",
      "tasks",
      "applications",
      "attendance",
      "reviews",
      "chat",
    ]);
  });

  it("co-organisateur (capacités déléguées) sur un brouillon : ni modification ni candidatures", () => {
    const links = eventManageLinks({ id: 4, status: "draft", canManage: false, capabilities: ["tasks", "applications", "attendance", "reviews", "chat_lead"] }, null);
    assert.deepEqual(keys(links), ["view", "tasks"]);
  });

  it("bénévole : aucun lien de gestion", () => {
    assert.deepEqual(eventManageLinks({ id: 4, status: "published", canManage: false, capabilities: [] }, 9), []);
  });
});
