// Tests du résumé des critères de recherche (node:test). Lancement : npm run test:unit
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { criteriaToSearchQuery, listValue, summarizeCriteria } from "../src/utils/criteria-summary.ts";

describe("summarizeCriteria", () => {
  it("critères vides : aucun libellé", () => {
    assert.deepEqual(summarizeCriteria({}), []);
  });

  it("lieu, rayon et période en français", () => {
    assert.deepEqual(summarizeCriteria({ place: "Metz", radius: "20", period: "weekend" }), ["Metz, 20 km", "Ce week-end"]);
  });

  it("dates personnalisées au format français", () => {
    assert.deepEqual(summarizeCriteria({ period: "custom", from: "2026-12-01", to: "2026-12-15" }), [
      "Du 01/12/2026 au 15/12/2026",
    ]);
    assert.deepEqual(summarizeCriteria({ from: "2026-12-01" }), ["À partir du 01/12/2026"]);
  });

  it("position sans nom : jamais de coordonnées affichées", () => {
    const text = summarizeCriteria({ lat: "48.57", lng: "7.75", radius: "10" }).join(" ");
    assert.equal(text, "Autour d'une position, 10 km");
    assert.ok(!text.includes("48.57"));
  });

  it("listes en tableau ou séparées par des virgules, libellés de catégories", () => {
    const parts = summarizeCriteria(
      { mode: "missions", q: "tri", categories: "accueil,logistique", types: ["Sport", "Culture"], duration: ["lt2"], timeOfDay: "morning,evening" },
      { categoryLabels: { accueil: "Accueil et information" } },
    );
    assert.deepEqual(parts, [
      "Missions",
      "« tri »",
      "Types : Sport, Culture",
      "Missions : Accueil et information, logistique",
      "Durée : moins de 2 h",
      "Moment : matin, soir",
    ]);
  });

  it("disponibilité « all » ignorée, associations comptées, tri nommé", () => {
    assert.deepEqual(summarizeCriteria({ availability: "all", organizations: "3,4", sort: "seats" }), [
      "2 associations",
      "Tri : places restantes",
    ]);
    assert.deepEqual(summarizeCriteria({ availability: "waitlist", organizations: ["3"] }), [
      "1 association",
      "Liste d'attente possible",
    ]);
  });
});

describe("criteriaToSearchQuery", () => {
  it("jointure par virgules, coordonnées arrondies, page ignorée, paramètre additionnel", () => {
    const query = criteriaToSearchQuery(
      { q: "a b", lat: "48.5734", lng: "7.7521", types: ["Sport", "Culture"], page: "3", period: "" },
      { saved: "12" },
    );
    const params = new URLSearchParams(query);
    assert.equal(params.get("q"), "a b");
    assert.equal(params.get("lat"), "48.57");
    assert.equal(params.get("lng"), "7.75");
    assert.equal(params.get("types"), "Sport,Culture");
    assert.equal(params.get("saved"), "12");
    assert.equal(params.has("page"), false);
    assert.equal(params.has("period"), false);
  });

  it("listValue", () => {
    assert.deepEqual(listValue(undefined), []);
    assert.deepEqual(listValue("a, b,,c"), ["a", "b", "c"]);
  });
});
