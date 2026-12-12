import assert from "node:assert/strict";
import { test } from "node:test";
import { formatBytes, formatStorageUsage, totalStorageBytes } from "../src/utils/storage-usage.ts";

test("les tailles en octets utilisent une unité et des décimales adaptées", () => {
  assert.equal(formatBytes(0), "0 octet");
  assert.equal(formatBytes(1), "1 octet");
  assert.equal(formatBytes(700), "700 octets");
  assert.equal(formatBytes(1536), "1,5 Ko");
  assert.equal(formatBytes(1024 ** 2), "1 Mo");
  assert.equal(formatBytes(2.5 * 1024 ** 3), "2,5 Go");
  for (const invalid of [NaN, Infinity, -1, null, undefined, "1024", { files: 1, bytes: 1024 }]) {
    assert.equal(formatBytes(invalid), "Mesure indisponible");
  }
});

test("une catégorie vide se distingue d’une mesure inconnue", () => {
  assert.equal(formatStorageUsage({ files: 0, bytes: 0 }), "Aucun fichier · 0 octet");
  assert.equal(formatStorageUsage({ files: 1, bytes: 12 }), "1 fichier · 12 octets");
  assert.equal(formatStorageUsage({ files: 2, bytes: 2048 }), "2 fichiers · 2 Ko");
  assert.equal(formatStorageUsage(null), "Mesure indisponible");
  assert.equal(formatStorageUsage({ files: 0, bytes: NaN }), "Mesure indisponible");
});

test("le total additionne les seuls compteurs valides, sans total partiel", () => {
  const categories = [{ files: 1, bytes: 700 }, { files: 0, bytes: 0 }, { files: 2, bytes: 4096 }];
  assert.equal(totalStorageBytes(categories), 4796);
  assert.equal(totalStorageBytes([...categories, null]), null);
  assert.equal(totalStorageBytes([{ files: 0, bytes: 20 }]), null);
});
