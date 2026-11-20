// Tests du calendrier « Mes engagements » (node:test). Lancement : npm run test:unit
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  addDays,
  groupByDay,
  itemDays,
  monthGrid,
  parisDayKey,
  shiftAnchor,
  timeLabel,
  visibleRange,
  weekDays,
  weekdayIndex,
} from "../src/utils/calendar.ts";
import type { CalendarItem } from "../src/interfaces/Discovery.ts";

const item = (key: string, start: string, end: string, over: Partial<CalendarItem> = {}): CalendarItem => ({
  key,
  kind: "assignment",
  start,
  end,
  timezone: "Europe/Paris",
  eventId: 1,
  eventName: "Événement",
  taskName: null,
  slotId: null,
  city: null,
  status: "active",
  ...over,
});

describe("grille du mois", () => {
  it("commence le lundi et couvre tout le mois (novembre 2026 : 6 semaines)", () => {
    const grid = monthGrid(2026, 11);
    assert.equal(grid.length, 6);
    assert.equal(grid[0][0].key, "2026-10-26");
    assert.equal(grid[0][0].inMonth, false);
    assert.equal(grid[0][6].key, "2026-11-01");
    assert.equal(grid[0][6].inMonth, true);
    assert.equal(grid[5][6].key, "2026-12-06");
    assert.ok(grid.every((week) => week.length === 7 && weekdayIndex(week[0].key) === 0));
  });

  it("février 2027 : exactement 4 semaines", () => {
    const grid = monthGrid(2027, 2);
    assert.equal(grid.length, 4);
    assert.equal(grid[0][0].key, "2027-02-01");
    assert.equal(grid[3][6].key, "2027-02-28");
  });

  it("année bissextile", () => {
    const days = monthGrid(2028, 2).flat().filter((d) => d.inMonth);
    assert.equal(days.length, 29);
  });
});

describe("semaine et navigation", () => {
  it("semaine du lundi au dimanche", () => {
    const days = weekDays("2026-11-18");
    assert.equal(days[0], "2026-11-16");
    assert.equal(days[6], "2026-11-22");
  });

  it("période visible selon la vue", () => {
    assert.deepEqual(visibleRange("week", "2026-11-18"), { from: "2026-11-16", to: "2026-11-22" });
    assert.deepEqual(visibleRange("agenda", "2026-11-18"), { from: "2026-11-01", to: "2026-11-30" });
    assert.deepEqual(visibleRange("month", "2026-11-18"), { from: "2026-10-26", to: "2026-12-06" });
  });

  it("précédent / suivant : mois borné à sa fin, semaine = 7 jours", () => {
    assert.equal(shiftAnchor("month", "2026-01-31", 1), "2026-02-28");
    assert.equal(shiftAnchor("month", "2026-01-15", -1), "2025-12-15");
    assert.equal(shiftAnchor("week", "2026-11-18", 1), "2026-11-25");
    assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  });
});

describe("fuseau Europe/Paris", () => {
  it("jour civil parisien, pas le jour UTC (heure d'été puis d'hiver)", () => {
    assert.equal(parisDayKey("2026-07-14T22:30:00Z"), "2026-07-15");
    assert.equal(parisDayKey("2026-12-14T22:30:00Z"), "2026-12-14");
  });

  it("changement d'heure du 25 octobre 2026", () => {
    // 00:30 CEST le 25 (UTC+2), 23:59 CET le 25 (UTC+1), puis 00:00 CET le 26
    assert.equal(parisDayKey("2026-10-24T22:30:00Z"), "2026-10-25");
    assert.equal(parisDayKey("2026-10-25T22:59:00Z"), "2026-10-25");
    assert.equal(parisDayKey("2026-10-25T23:00:00Z"), "2026-10-26");
  });

  it("mission de nuit à cheval sur le changement d'heure : deux jours", () => {
    const night = item("a", "2026-10-25T20:00:00Z", "2026-10-26T05:00:00Z");
    assert.deepEqual(itemDays(night), ["2026-10-25", "2026-10-26"]);
  });
});

describe("regroupement par jour", () => {
  it("une entrée par élément et par jour, sans doublon même si l'élément est répété", () => {
    const a = item("a", "2026-11-18T09:00:00Z", "2026-11-18T11:00:00Z");
    const groups = groupByDay([a, a, { ...a }], "2026-11-16", "2026-11-22");
    assert.equal(groups.size, 1);
    assert.equal(groups.get("2026-11-18")?.length, 1);
  });

  it("élément multi-jours : une entrée par jour avec suite signalée, bornée à la période", () => {
    const long = item("b", "2026-11-17T08:00:00Z", "2026-11-19T10:00:00Z");
    const groups = groupByDay([long], "2026-11-18", "2026-11-30");
    assert.deepEqual([...groups.keys()], ["2026-11-18", "2026-11-19"]);
    const first = groups.get("2026-11-18")![0];
    assert.equal(first.fromPrevious, true);
    assert.equal(first.toNext, true);
    assert.equal(timeLabel(first), "Toute la journée");
    const last = groups.get("2026-11-19")![0];
    assert.equal(last.toNext, false);
    assert.match(timeLabel(last), /^Jusqu'à /);
  });

  it("fin exactement à minuit : pas de jour supplémentaire", () => {
    const e = item("c", "2026-11-18T20:00:00Z", "2026-11-18T23:00:00Z"); // 21:00 → minuit Paris
    assert.deepEqual(itemDays(e), ["2026-11-18"]);
  });

  it("tri par heure de début puis par clé ; clés d'entrée stables", () => {
    const late = item("z", "2026-11-18T14:00:00Z", "2026-11-18T15:00:00Z");
    const early = item("m", "2026-11-18T08:00:00Z", "2026-11-18T09:00:00Z");
    const same = item("a", "2026-11-18T08:00:00Z", "2026-11-18T09:00:00Z");
    const entries = groupByDay([late, early, same], "2026-11-18", "2026-11-18").get("2026-11-18")!;
    assert.deepEqual(entries.map((e) => e.id), ["a@2026-11-18", "m@2026-11-18", "z@2026-11-18"]);
  });

  it("éléments hors période ignorés ; dates invalides sans effet", () => {
    const out = item("o", "2026-12-20T09:00:00Z", "2026-12-20T10:00:00Z");
    const bad = item("x", "n'importe quoi", "n'importe quoi");
    assert.equal(groupByDay([out, bad], "2026-11-01", "2026-11-30").size, 0);
  });
});
