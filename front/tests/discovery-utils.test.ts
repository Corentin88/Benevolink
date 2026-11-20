// Utilitaires purs de découverte (lot 8) : critères ⇄ URL, historique, géométrie, formatage.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  countFilters,
  criteriaFromRecord,
  criteriaToSaved,
  filterEntries,
  parseCriteria,
  patchCriteria,
  removeFilter,
  resetFilters,
  searchUrl,
  serializeCriteria,
} from "../src/utils/search-criteria.ts";
import { addEntry, normalizeQuery, parseStored, purgeOld, removeEntry, HISTORY_MAX_AGE_MS } from "../src/utils/search-history.ts";
import { bboxString, circleRing, clampZoom, directionsUrl, haversineKm, parseBbox } from "../src/utils/map-geometry.ts";
import {
  formatCardDates,
  formatDistance,
  formatDuration,
  formatMissionWhen,
  missionSeatsMeta,
  seatsMeta,
  urgencyBadge,
} from "../src/utils/discovery-format.ts";

const parse = (qs: string) => parseCriteria(new URLSearchParams(qs));

describe("search-criteria", () => {
  it("lit les listes (virgules ou clé répétée), dédoublonne, ignore les valeurs inconnues", () => {
    const c = parse("types=Sport,Culture&types=Sport&phase=before,nope&urgency=urgent&practical=meal,parking");
    assert.deepEqual(c.types, ["Sport", "Culture"]);
    assert.deepEqual(c.phase, ["before"]);
    assert.deepEqual(c.urgency, ["urgent"]);
    assert.deepEqual(c.practical, ["meal", "parking"]);
  });

  it("arrondit lat/lng à 2 décimales et ignore les coordonnées invalides", () => {
    const c = parse("lat=48.856614&lng=2.352222&radius=20");
    assert.equal(c.lat, 48.86);
    assert.equal(c.lng, 2.35);
    assert.equal(c.radius, 20);
    assert.equal(parse("lat=abc&lng=2").lat, undefined);
    assert.equal(parse("lat=95&lng=2").lat, undefined);
    assert.equal(parse("lat=48&lng=2&radius=500").radius, undefined);
  });

  it("la sérialisation ne contient jamais de GPS exact", () => {
    const qs = serializeCriteria({ lat: 48.856614, lng: 2.352222, radius: 10 }).toString();
    assert.equal(qs, "lat=48.86&lng=2.35&radius=10");
  });

  it("aller-retour URL → critères → URL", () => {
    const qs = "q=festival&lat=48.86&lng=2.35&radius=20&period=week&types=Sport%2CCulture&organizations=3%2C5&availability=available&sort=date&page=2";
    const c = parse(qs);
    assert.deepEqual(c.organizations, [3, 5]);
    assert.equal(serializeCriteria(c).toString(), new URLSearchParams(qs).toString());
  });

  it("les valeurs par défaut ne sont pas écrites", () => {
    assert.equal(serializeCriteria({ mode: "events", availability: "all", page: 1 }).toString(), "");
    assert.equal(serializeCriteria({ mode: "missions" }).toString(), "mode=missions");
  });

  it("la zone (bbox) remplace centre et rayon", () => {
    const c = parse("bbox=2.1,48.7,2.5,48.9&lat=48.86&lng=2.35&radius=10");
    assert.equal(c.bbox, "2.1,48.7,2.5,48.9");
    assert.equal(c.lat, undefined);
    assert.equal(c.radius, undefined);
    const next = patchCriteria({ lat: 48.86, lng: 2.35, radius: 10 }, { bbox: "1,2,3,4" });
    assert.deepEqual(next, { bbox: "1,2,3,4" });
    assert.equal(patchCriteria({ bbox: "1,2,3,4" }, { lat: 1, lng: 2 }).bbox, undefined);
  });

  it("les dates libres n'existent qu'avec la période personnalisée", () => {
    assert.equal(parse("period=week&from=2026-01-01").from, undefined);
    assert.equal(parse("period=custom&from=2026-01-01&to=2026-01-31").to, "2026-01-31");
  });

  it("la page est retirée quand un filtre change, conservée quand seule la page change", () => {
    assert.equal(patchCriteria({ page: 3, q: "a" }, { q: "ab" }).page, undefined);
    assert.equal(patchCriteria({ page: 3, q: "a" }, { page: 4 }).page, 4);
    assert.equal(patchCriteria({ q: "a" }, { q: undefined }).q, undefined);
  });

  it("puces : une par valeur, suppression individuelle, réinitialisation", () => {
    const c = parse("types=Sport,Culture&lat=48.86&lng=2.35&radius=10&availability=waitlist&q=x&page=2&sort=date&mode=missions");
    const entries = filterEntries(c);
    assert.equal(countFilters(c), 5);
    assert.deepEqual(entries.map((e) => e.id), ["q", "place", "types:Sport", "types:Culture", "availability"]);
    const without = removeFilter(c, entries.find((e) => e.id === "types:Sport")!);
    assert.deepEqual(without.types, ["Culture"]);
    assert.equal(without.page, undefined);
    assert.equal(removeFilter(without, { id: "types:Culture", key: "types", value: "Culture" }).types, undefined);
    assert.equal(removeFilter(c, entries.find((e) => e.id === "place")!).lat, undefined);
    assert.deepEqual(resetFilters(c), { mode: "missions", sort: "date" });
  });

  it("recherches enregistrées et lien « Voir tout »", () => {
    const saved = criteriaToSaved(parse("types=Sport,Culture&q=x&lat=48.86&lng=2.35&radius=10&organizations=4"));
    assert.deepEqual(saved.types, ["Sport", "Culture"]);
    assert.deepEqual(saved.organizations, ["4"]);
    assert.equal(saved.lat, "48.86");
    assert.deepEqual(criteriaFromRecord(saved).organizations, [4]);
    assert.equal(searchUrl({ mode: "missions", urgency: "urgent" }), "/recherche?mode=missions&urgency=urgent");
    assert.equal(searchUrl({}), "/recherche");
  });
});

describe("search-history", () => {
  const NOW = Date.UTC(2026, 10, 20);

  it("ajoute en tête, sans doublon insensible à la casse et aux accents", () => {
    let list = addEntry([], "Fête de la musique", NOW);
    list = addEntry(list, "autre", NOW + 1);
    list = addEntry(list, "FETE   de la Musique", NOW + 2);
    assert.deepEqual(list.map((e) => e.query), ["FETE de la Musique", "autre"]);
    assert.equal(normalizeQuery("  Évènement  "), "evenement");
  });

  it("borne à 10 entrées et ignore les requêtes trop courtes", () => {
    let list = [] as ReturnType<typeof addEntry>;
    for (let i = 0; i < 14; i++) list = addEntry(list, `recherche ${i}`, NOW + i);
    assert.equal(list.length, 10);
    assert.equal(list[0].query, "recherche 13");
    assert.equal(addEntry(list, "a", NOW + 100).length, 10);
  });

  it("purge au-delà de 90 jours", () => {
    const old = { query: "vieux", at: NOW - HISTORY_MAX_AGE_MS - 1 };
    const fresh = { query: "récent", at: NOW - 1000 };
    assert.deepEqual(purgeOld([old, fresh], NOW), [fresh]);
    assert.deepEqual(addEntry([old], "neuf", NOW).map((e) => e.query), ["neuf"]);
  });

  it("lecture tolérante et suppression", () => {
    assert.deepEqual(parseStored("pas du json", NOW), []);
    assert.deepEqual(parseStored('{"a":1}', NOW), []);
    assert.deepEqual(parseStored(JSON.stringify([{ query: "ok", at: NOW }, { query: 3 }]), NOW), [{ query: "ok", at: NOW }]);
    assert.deepEqual(removeEntry([{ query: "Été", at: NOW }], "ete"), []);
  });
});

describe("map-geometry", () => {
  it("le cercle de rayon est fermé et à la bonne distance du centre", () => {
    const ring = circleRing(48.86, 2.35, 20, 64);
    assert.equal(ring.length, 65);
    assert.deepEqual(ring[0], ring[64]);
    for (const [lng, lat] of ring) assert.ok(Math.abs(haversineKm(48.86, 2.35, lat, lng) - 20) < 0.05);
  });

  it("bbox arrondie à 3 décimales, lecture et zoom", () => {
    assert.equal(bboxString(2.123456, 48.7, 2.5, 48.98765), "2.123,48.700,2.500,48.988");
    assert.deepEqual(parseBbox("1,2,3,4"), [1, 2, 3, 4]);
    assert.equal(parseBbox("1,2,3"), null);
    assert.equal(clampZoom(0.2), 1);
    assert.equal(clampZoom(22), 18);
  });

  it("liens d'itinéraire", () => {
    assert.match(directionsUrl(48.8566, 2.3522, false), /^https:\/\/www\.openstreetmap\.org\/directions\?to=48\.85660%2C2\.35220$/);
    assert.equal(directionsUrl(48.8566, 2.3522, true), "geo:48.85660,2.35220?q=48.85660,2.35220");
  });
});

describe("discovery-format", () => {
  it("distance", () => {
    assert.equal(formatDistance(null), null);
    assert.equal(formatDistance(0.42), "420 m");
    assert.equal(formatDistance(3.42), "3,4 km");
    assert.equal(formatDistance(27.4), "27 km");
  });

  it("durée", () => {
    assert.equal(formatDuration(45), "45 min");
    assert.equal(formatDuration(120), "2 h");
    assert.equal(formatDuration(150), "2 h 30");
  });

  it("dates dans le fuseau de l'événement", () => {
    // 22 h UTC le 5 juin = 00 h le 6 juin à Paris
    assert.match(formatCardDates("2026-06-05T22:00:00.000Z", "2026-06-06T10:00:00.000Z", "Europe/Paris"), /6 juin/);
    assert.match(formatCardDates("2026-06-05T22:00:00.000Z", "2026-06-06T10:00:00.000Z", "UTC"), /5 juin – 6 juin|5 – 6 juin/);
    assert.equal(formatCardDates(null, null), "Dates à venir");
    assert.match(formatCardDates("2026-06-06T08:00:00Z", "2026-06-08T08:00:00Z"), /6 – 8 juin/);
    assert.match(formatMissionWhen("2026-06-06T07:00:00Z", "2026-06-06T10:00:00Z"), /09:00 – 12:00/);
  });

  it("urgence et places", () => {
    assert.equal(urgencyBadge(null), null);
    assert.equal(urgencyBadge("recruiting"), null);
    assert.deepEqual(urgencyBadge("urgent"), { label: "Urgent", tone: "danger" });
    assert.equal(urgencyBadge("needed")?.label, "Besoin proche");
    assert.equal(seatsMeta({ hasMissions: false, full: false, freeSeats: 0, waitlist: false }), null);
    assert.equal(seatsMeta({ hasMissions: true, full: false, freeSeats: 1, waitlist: false })?.label, "1 place libre");
    assert.equal(seatsMeta({ hasMissions: true, full: true, freeSeats: 0, waitlist: true })?.label, "Complet · liste d'attente");
    assert.equal(seatsMeta({ hasMissions: true, full: true, freeSeats: 0, waitlist: false })?.label, "Complet");
    assert.equal(missionSeatsMeta("open", 3).label, "3 places libres");
    assert.equal(missionSeatsMeta("closed", 0).label, "Inscriptions fermées");
  });
});

describe("search-criteria — mémorisation et élargissement", () => {
  it("la mémorisation locale ne contient aucune coordonnée", async () => {
    const { stripForStorage } = await import("../src/utils/search-criteria.ts");
    const c = parse("q=a&types=Sport&lat=48.86&lng=2.35&radius=10&place=Paris&bbox=1,2,3,4&page=3");
    assert.deepEqual(stripForStorage(c), { q: "a", types: ["Sport"] });
  });

  it("suggestions d'élargissement : valeur remplacée ou retirée", async () => {
    const { applyParams } = await import("../src/utils/search-criteria.ts");
    const c = parse("q=a&lat=48.86&lng=2.35&radius=10&place=Paris&availability=available&page=2");
    assert.equal(applyParams(c, { radius: "50" }).radius, 50);
    assert.equal(applyParams(c, { availability: null }).availability, undefined);
    const noPlace = applyParams(c, { lat: null, lng: null });
    assert.equal(noPlace.lat, undefined);
    assert.equal(noPlace.radius, undefined);
    assert.equal(noPlace.q, "a");
    assert.equal(applyParams(c, { period: "month" }).page, undefined);
  });
});

describe("practical-info", () => {
  it("ne garde que les informations renseignées", async () => {
    const { cleanPracticalInfo } = await import("../src/utils/practical-info.ts");
    assert.equal(cleanPracticalInfo(null), null);
    assert.equal(cleanPracticalInfo({ meal: false, dressCode: "  ", minAge: 0 }), null);
    assert.deepEqual(cleanPracticalInfo({ meal: true, parking: false, dressCode: " bottes ", minAge: 16 }), { meal: true, dressCode: "bottes", minAge: 16 });
  });
});
