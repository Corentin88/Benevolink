// Pièces jointes du chat (lot 7g) : règles pures. Lancement : npm run test:unit
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  acceptAttribute,
  checkCount,
  checkFormat,
  checkQuotas,
  checkSize,
  chooseOutputFormat,
  extensionOf,
  formatSize,
  isFormatAllowed,
  kindOfFileName,
  needsReencode,
  renameWithExtension,
  scanStatusMeta,
  targetDimensions,
  uploadsReady,
  uploadStateLabel,
} from "../src/utils/chat-files.ts";

const MB = 1024 * 1024;
const quota = {
  role: "volunteer" as const,
  canUpload: true,
  fileMax: 5 * MB,
  filesPerMessage: 2,
  perDay: 20 * MB,
  perEvent: 10 * MB,
  usedDay: 0,
  usedEvent: 0,
  eventTotal: 100 * MB,
  eventUsed: 0,
  formats: ["jpeg", "png", "webp", "pdf"],
};

describe("formats", () => {
  it("dérive l'attribut accept des formats du quota", () => {
    assert.equal(acceptAttribute(["jpeg", "png", "webp", "pdf"]), ".jpg,.jpeg,.png,.webp,.pdf");
    assert.equal(acceptAttribute(["docx", "csv"]), ".docx,.csv");
  });
  it("accepte jpg comme jpeg et refuse le reste", () => {
    assert.equal(isFormatAllowed("Photo.JPG", quota.formats), true);
    assert.equal(isFormatAllowed("note.docx", quota.formats), false);
    assert.equal(isFormatAllowed("sans-extension", quota.formats), false);
    assert.match(checkFormat("note.docx", quota.formats) ?? "", /non autorisé/);
    assert.equal(checkFormat("a.pdf", quota.formats), null);
  });
  it("lit l'extension et le type", () => {
    assert.equal(extensionOf("a.b.PDF"), "pdf");
    assert.equal(extensionOf("fichier."), "");
    assert.equal(kindOfFileName("t.xlsx"), "spreadsheet");
    assert.equal(kindOfFileName("t.exe"), null);
  });
});

describe("tailles et quotas", () => {
  it("formate en français", () => {
    assert.equal(formatSize(512), "512 o");
    assert.equal(formatSize(2048), "2 Ko");
    assert.equal(formatSize(1.5 * MB), "1,5 Mo");
    assert.equal(formatSize(5 * MB), "5 Mo");
  });
  it("contrôle taille, nombre et quotas", () => {
    assert.equal(checkSize("a.pdf", 6 * MB, quota.fileMax)?.includes("dépasse"), true);
    assert.equal(checkSize("a.pdf", 0, quota.fileMax)?.includes("vide"), true);
    assert.equal(checkSize("a.pdf", MB, quota.fileMax), null);
    assert.match(checkCount("a.pdf", 2, 2) ?? "", /2 fichiers au maximum/);
    assert.equal(checkCount("a.pdf", 1, 2), null);
    assert.match(checkQuotas("a.pdf", 3 * MB, { ...quota, usedDay: 18 * MB })!, /quotidien/);
    assert.match(checkQuotas("a.pdf", 3 * MB, { ...quota, usedEvent: 8 * MB })!, /cet événement/);
    assert.match(checkQuotas("a.pdf", MB, { ...quota, eventUsed: 100 * MB })!, /plein/);
    assert.match(checkQuotas("a.pdf", 3 * MB, quota, 8 * MB)!, /cet événement/);
    assert.equal(checkQuotas("a.pdf", MB, quota), null);
  });
});

describe("redimensionnement des images", () => {
  it("calcule les dimensions cibles en conservant le ratio", () => {
    assert.deepEqual(targetDimensions(5120, 2560), { width: 2560, height: 1280, resized: true });
    assert.deepEqual(targetDimensions(1000, 800), { width: 1000, height: 800, resized: false });
    assert.deepEqual(targetDimensions(2560, 2560), { width: 2560, height: 2560, resized: false });
  });
  it("ré-encode au-delà de 2560 px ou 1,5 Mo", () => {
    assert.equal(needsReencode({ width: 3000, height: 100, size: 100 }), true);
    assert.equal(needsReencode({ width: 100, height: 100, size: 1.6 * MB }), true);
    assert.equal(needsReencode({ width: 100, height: 100, size: 1.5 * MB }), false);
  });
  it("choisit le format de sortie", () => {
    assert.deepEqual(chooseOutputFormat({ mime: "image/jpeg", hasAlpha: false, webpSupported: true }), {
      mime: "image/jpeg",
      quality: 0.85,
      extension: "jpg",
    });
    assert.equal(chooseOutputFormat({ mime: "image/png", hasAlpha: false, webpSupported: true }).mime, "image/jpeg");
    assert.deepEqual(chooseOutputFormat({ mime: "image/png", hasAlpha: true, webpSupported: true }), {
      mime: "image/webp",
      quality: 0.9,
      extension: "webp",
    });
    assert.equal(chooseOutputFormat({ mime: "image/png", hasAlpha: true, webpSupported: false }).mime, "image/png");
  });
  it("renomme l'extension", () => {
    assert.equal(renameWithExtension("photo.png", "jpg"), "photo.jpg");
    assert.equal(renameWithExtension("a.b.png", "webp"), "a.b.webp");
    assert.equal(renameWithExtension("sans", "jpg"), "sans.jpg");
  });
});

describe("états", () => {
  it("libelle les états de téléversement", () => {
    assert.equal(uploadStateLabel("uploading", 41.6), "Téléversement… 42 %");
    assert.equal(uploadStateLabel("scanning", 100), "Analyse antivirus en cours");
    assert.equal(uploadStateLabel("rejected", 100, "virus"), "Refusé : virus");
    assert.equal(uploadStateLabel("available", 100), "Prêt");
  });
  it("n'autorise l'envoi que si tout est téléversé", () => {
    assert.equal(uploadsReady(["scanning", "available"]), true);
    assert.equal(uploadsReady([]), true);
    assert.equal(uploadsReady(["uploading", "available"]), false);
    assert.equal(uploadsReady(["rejected"]), false);
    assert.equal(uploadsReady(["error"]), false);
  });
  it("bloque les justificatifs en analyse ou refusés", () => {
    assert.equal(scanStatusMeta("pending")?.label, "Analyse en cours");
    assert.equal(scanStatusMeta("infected")?.label, "Refusé");
    assert.equal(scanStatusMeta("failed")?.blocked, true);
    assert.equal(scanStatusMeta("clean"), null);
    assert.equal(scanStatusMeta("legacy"), null);
    assert.equal(scanStatusMeta(undefined), null);
  });
});
